// Adapter between the transport-agnostic sharing layer and a message
// channel shaped like the multiplayer plugin's multiplayer:send /
// multiplayer:event hooks: send(name, data) out, handleMessage(name,
// data, { id }) in. Not wired into the sample yet (V2-08); this is the
// contract a real transport binding must satisfy, tested over loopback.
import { createWorldHost, createWorldReplica } from './world-sharing.js';

export const WORLD_SHARING_MESSAGES = Object.freeze({
  join: 'world:join',
  snapshot: 'world:snapshot',
  request: 'world:request',
  response: 'world:response',
  event: 'world:event'
});

// options:
//   runtime: this peer's WorldRuntime (host authority or guest replica)
//   selfId / hostId: peer IDs; isHost decides the role for this session
//   members(): current member IDs including self (host checks senders)
//   send(name, data): broadcast/relay through the transport
//   onResyncNeeded(snapshotEnvelope): guest hit a sequence gap after
//     already applying state; the caller must rebuild the replica
//     runtime and apply the snapshot there (restore is init-only).
export function createWorldSharingEndpoint({
  runtime, selfId, isHost, members = () => [selfId], send,
  onResyncNeeded = () => {}
}) {
  if (typeof send !== 'function') throw new Error('world sharing endpoint requires send(name, data)');
  let requestCounter = 0;
  let closed = null; // refusal code once the session has ended
  const pending = new Map(); // requestId -> resolve

  const host = isHost ? createWorldHost(runtime, {
    members: () => new Set(members()),
    broadcast: envelope => send(WORLD_SHARING_MESSAGES.event, envelope)
  }) : null;
  const replica = isHost ? null : createWorldReplica(runtime);

  function settle(response) {
    const resolve = pending.get(response?.requestId);
    if (resolve) {
      pending.delete(response.requestId);
      resolve(response);
    }
  }

  return {
    get isHost() { return isHost; },
    get closed() { return closed; },

    // End the session (host left, transport gone). Pending requests are
    // settled with the code instead of hanging; later requests refuse.
    // No automatic host transfer: rejoining starts a new session.
    close(code = 'session-ended') {
      if (closed) return;
      closed = code;
      for (const [requestId, resolve] of pending)
        resolve({ kind: 'world-action-response', requestId, ok: false, code });
      pending.clear();
    },
    get sequence() { return isHost ? host.sequence : replica.sequence; },

    // Guest: ask the host for a snapshot. Host: no-op.
    join() {
      if (!isHost) send(WORLD_SHARING_MESSAGES.join, { from: selfId });
    },

    // Returns a promise for the host response. Retrying with the same
    // requestId is safe: the host replays instead of re-applying.
    requestAction(action, requestId = selfId + '-' + (++requestCounter)) {
      if (closed) return Promise.resolve(
        { kind: 'world-action-response', requestId, ok: false, code: closed });
      const envelope = { kind: 'world-action-request', requestId, action };
      if (isHost) return Promise.resolve(host.request(selfId, envelope));
      return new Promise(resolve => {
        pending.set(requestId, resolve);
        send(WORLD_SHARING_MESSAGES.request, envelope);
      });
    },

    handleMessage(name, data, meta = {}) {
      if (closed) return;
      if (isHost) {
        if (name === WORLD_SHARING_MESSAGES.join) {
          send(WORLD_SHARING_MESSAGES.snapshot, { to: meta.id, ...host.joinSnapshot() });
        } else if (name === WORLD_SHARING_MESSAGES.request) {
          const response = host.request(meta.id, data);
          send(WORLD_SHARING_MESSAGES.response,
            { to: meta.id, requestId: data?.requestId, ...response });
        }
        return;
      }
      if (name === WORLD_SHARING_MESSAGES.snapshot && data?.to === selfId) {
        const result = replica.applySnapshot(data);
        if (!result.ok && replica.sequence !== null) onResyncNeeded(data);
      } else if (name === WORLD_SHARING_MESSAGES.event) {
        const result = replica.applyEvent(data);
        if (!result.ok && result.code === 'sequence-gap') {
          send(WORLD_SHARING_MESSAGES.join, { from: selfId });
        }
      } else if (name === WORLD_SHARING_MESSAGES.response && data?.to === selfId) {
        settle(data);
      }
    }
  };
}
