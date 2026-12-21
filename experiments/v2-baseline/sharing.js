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
