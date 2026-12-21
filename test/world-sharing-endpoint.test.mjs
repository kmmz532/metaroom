import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorldSharingEndpoint } from '../src/world/world-sharing-endpoint.js';
import { createBaselineRuntime, DOOR_ID } from '../experiments/v2-baseline/device-state.js';

// Loopback transport shaped like multiplayer:send / multiplayer:event.
// Messages are JSON-cloned, as a real wire would.
function loopback() {
  const peers = new Map();
  const deliver = (from, name, data) => {
    for (const [id, endpoint] of peers) {
      if (id !== from) endpoint.handleMessage(name, JSON.parse(JSON.stringify(data)), { id: from });
    }
  };
  return {
    add(id, make) {
      const endpoint = make((name, data) => deliver(id, name, data));
      peers.set(id, endpoint);
      return endpoint;
    }
  };
}

const doorAction = (runtime, expectedVersion, actionType = 'toggle', payload = null) => ({
  worldId: runtime.id, objectId: DOOR_ID, actionType, expectedVersion, payload
});

test('guest joins from snapshot, acts through the host, and both sides converge', async () => {
  const bus = loopback();
  const hostRuntime = createBaselineRuntime();
  const guestRuntime = createBaselineRuntime();
  const members = () => ['host', 'guest'];
  const host = bus.add('host', send => createWorldSharingEndpoint({
    runtime: hostRuntime, selfId: 'host', isHost: true, members, send
  }));
  const guest = bus.add('guest', send => createWorldSharingEndpoint({
    runtime: guestRuntime, selfId: 'guest', isHost: false, members, send
  }));

  await host.requestAction(doorAction(hostRuntime, 0, 'set-open', true));
  guest.join();
  assert.equal(guestRuntime.read(DOOR_ID).state.open, true);
  assert.equal(guest.sequence, 1);

  const response = await guest.requestAction(doorAction(guestRuntime, 1));
  assert.equal(response.ok, true);
  assert.equal(hostRuntime.read(DOOR_ID).state.open, false);
  assert.deepEqual(guestRuntime.read(DOOR_ID), hostRuntime.read(DOOR_ID));

  // A refused action reports its code and changes nothing on either side.
  const refused = await guest.requestAction(doorAction(guestRuntime, 1));
  assert.equal(refused.ok, false);
  assert.equal(refused.code, 'version-conflict');
  assert.deepEqual(guestRuntime.read(DOOR_ID), hostRuntime.read(DOOR_ID));
});

test('a non-member cannot act through the endpoint', async () => {
  const bus = loopback();
  const hostRuntime = createBaselineRuntime();
  bus.add('host', send => createWorldSharingEndpoint({
    runtime: hostRuntime, selfId: 'host', isHost: true, members: () => ['host'], send
  }));
  const outsiderRuntime = createBaselineRuntime();
  const outsider = bus.add('outsider', send => createWorldSharingEndpoint({
    runtime: outsiderRuntime, selfId: 'outsider', isHost: false, send
  }));
  const response = await outsider.requestAction(doorAction(outsiderRuntime, 0));
  assert.equal(response.ok, false);
  assert.equal(response.code, 'not-a-member');
  assert.equal(hostRuntime.read(DOOR_ID).version, 0);
});
