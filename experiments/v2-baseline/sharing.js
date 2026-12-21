// Optional two-tab sharing for the baseline fixture (V2-08).
// Transport is a BroadcastChannel between tabs of the same browser:
// enough to exercise the real endpoint contract in two live clients,
// not a substitute for P2P verification. Open ?share=host in one tab
// and ?share=guest in another; toggling the door in either tab goes
// through the host authority and converges on both sides.
import { createWorldSharingEndpoint } from 'metaroom/world/world-sharing-endpoint.js';
import { DOOR_ID } from './device-state.js';

export function createBaselineSharing({ runtime, role, channel, selfId }) {
  const isHost = role === 'host';
  const knownMembers = new Set([selfId]);
  const endpoint = createWorldSharingEndpoint({
    runtime,
    selfId,
    isHost,
    members: () => [...knownMembers],
    send: (name, data) => channel.postMessage({ from: selfId, name, data }),
    onResyncNeeded: () => {
      // Replica state diverged beyond in-place repair; a reload rejoins
      // from a fresh snapshot. Surfaced, never silently continued.
      globalThis.location?.reload();
    }
  });
  channel.onmessage = event => {
    const { from, name, data } = event.data ?? {};
    if (!from || from === selfId || typeof name !== 'string') return;
    knownMembers.add(from);
    endpoint.handleMessage(name, data, { id: from });
  };
  if (!isHost) endpoint.join();
  return {
    endpoint,
    toggleDoor: () => endpoint.requestAction({
      worldId: runtime.id,
      objectId: DOOR_ID,
      actionType: 'toggle',
      expectedVersion: runtime.read(DOOR_ID).version,
      payload: null
    })
  };
}

// P2P sharing over the multiplayer plugin (?share=p2p). The role is only
// known once the session connects, so the endpoint is created lazily on
// first connection; a guest then late-joins from the host snapshot.
// Both sides start from a fresh runtime in this mode (see main.js).
export function createBaselineP2pSharing({ runtime, hooks, multiplayer, onSessionEnd = () => {} }) {
  let endpoint = null;
  let sessionHostId = null;
  function ensureEndpoint() {
    const mp = multiplayer();
    if (endpoint) {
      // Host departure or transport loss ends the session: settle pending
      // requests, refuse new ones, and tell the page. No host transfer.
      if (!endpoint.closed && (!mp?.isConnected() ||
          (!endpoint.isHost && mp.hostId() !== sessionHostId))) {
        endpoint.close('host-left');
        onSessionEnd();
      }
      return endpoint;
    }
    if (!mp?.isConnected() || !mp.selfId()) return endpoint;
    sessionHostId = mp.hostId();
    const selfId = mp.selfId();
    endpoint = createWorldSharingEndpoint({
      runtime,
      selfId,
      isHost: mp.isHost(),
      members: () => [selfId, ...mp.members()],
      send: (name, data) => hooks.emit('multiplayer:send', name, data),
      onResyncNeeded: () => globalThis.location?.reload()
    });
    endpoint.join();
    return endpoint;
  }
  hooks.on('multiplayer:event', (name, data, meta) => {
    if (typeof name === 'string' && name.startsWith('world:'))
      ensureEndpoint()?.handleMessage(name, data, meta);
  });
  return {
    // Call periodically (or before acting) so a guest joins as soon as
    // the session is up, without waiting for the first door toggle.
    poll: ensureEndpoint,
    get connected() { return endpoint !== null; },
    toggleDoor: () => {
      const ready = ensureEndpoint();
      if (!ready) return Promise.resolve({ ok: false, code: 'not-connected' });
      return ready.requestAction({
        worldId: runtime.id,
        objectId: DOOR_ID,
        actionType: 'toggle',
        expectedVersion: runtime.read(DOOR_ID).version,
        payload: null
      });
    }
  };
}
