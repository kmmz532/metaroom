// Single-host sharing layer over WorldRuntime (V2-08).
// Transport-agnostic: the caller moves plain JSON envelopes between peers
// (P2P, WebSocket, or an in-process loop for tests). The host is the only
// authority; guests send requests and apply the host's sequenced events.

const refused = code => ({ ok: false, code });

function validRequestId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 128;
}

// Host side. `members` is a Set of sender IDs allowed to act, or a
// function returning one (for sessions whose membership changes); the
// host's own local actions go through request() with the host ID included.
export function createWorldHost(runtime, { members = new Set(), broadcast = () => {} } = {}) {
  let sequence = 0;
  const seen = new Map(); // senderId + '\n' + requestId -> response

  return {
    get sequence() { return sequence; },

    // Snapshot plus the sequence it corresponds to, for late joiners.
    joinSnapshot() {
      return { kind: 'world-snapshot', sequence, snapshot: runtime.createSnapshot() };
    },

    request(senderId, envelope) {
      const allowed = typeof members === 'function' ? members() : members;
      if (!allowed.has(senderId)) return refused('not-a-member');
      if (!envelope || envelope.kind !== 'world-action-request' ||
          !validRequestId(envelope.requestId)) return refused('invalid-request');
      const key = senderId + '\n' + envelope.requestId;
      if (seen.has(key)) return seen.get(key); // duplicate delivery: replay, never re-apply
      const result = runtime.applyAction(envelope.action);
      let response;
      if (!result.ok) {
        response = { kind: 'world-action-response', requestId: envelope.requestId, ok: false, code: result.code };
      } else if (!result.changed) {
        response = { kind: 'world-action-response', requestId: envelope.requestId, ok: true, changed: false, sequence };
      } else {
        sequence += 1;
        const event = { kind: 'world-event', sequence, event: result.event, payload: envelope.action.payload };
        response = { kind: 'world-action-response', requestId: envelope.requestId, ok: true, changed: true, sequence };
        seen.set(key, response);
        broadcast(event);
        return response;
      }
      seen.set(key, response);
      return response;
    }
  };
}

// Guest side. Wraps a fresh runtime with the same object definitions.
// Events must arrive in host sequence order; a gap is reported so the
// caller can rejoin from a snapshot instead of silently diverging.
export function createWorldReplica(runtime) {
  let sequence = null; // null until a snapshot establishes the base

  return {
    get sequence() { return sequence; },

    applySnapshot(envelope) {
      if (!envelope || envelope.kind !== 'world-snapshot' ||
          !Number.isSafeInteger(envelope.sequence) || envelope.sequence < 0)
        return refused('invalid-snapshot');
      const result = runtime.restoreSnapshot(envelope.snapshot);
      if (!result.ok) return result;
      sequence = envelope.sequence;
      return { ok: true, sequence };
    },

    applyEvent(envelope) {
      if (sequence === null) return refused('snapshot-required');
      if (!envelope || envelope.kind !== 'world-event' ||
          !Number.isSafeInteger(envelope.sequence)) return refused('invalid-event');
      if (envelope.sequence <= sequence) return { ok: true, duplicate: true, sequence };
      if (envelope.sequence !== sequence + 1)
        return { ok: false, code: 'sequence-gap', expected: sequence + 1, received: envelope.sequence };
      const { event } = envelope;
      const current = runtime.read(event?.object?.id);
      if (!current || event.worldId !== runtime.id ||
          event.eventType !== 'object-state-changed' ||
          event.object.version !== current.version + 1)
        return refused('event-mismatch');
      // Re-apply through the runtime so validation and notification run
      // exactly as on the host; the action must reproduce the host state.
      const result = runtime.applyAction({
        worldId: runtime.id,
        objectId: event.object.id,
        actionType: event.actionType,
        expectedVersion: current.version,
        payload: envelope.payload ?? null
      });
      if (!result.ok) return result;
      if (JSON.stringify(result.object.state) !== JSON.stringify(event.object.state))
        return refused('event-mismatch');
      sequence = envelope.sequence;
      return { ok: true, sequence };
    }
  };
}
