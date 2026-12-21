import assert from 'node:assert/strict';
import test from 'node:test';
import { createBaselineSharing } from '../experiments/v2-baseline/sharing.js';
import { createBaselineRuntime, DOOR_ID } from '../experiments/v2-baseline/device-state.js';

// Fake BroadcastChannel pair: JSON-cloned delivery to the other tab only,
// matching the real channel's no-self-delivery behaviour.
function channelPair() {
  const sides = [{}, {}];
  for (const [index, side] of sides.entries()) {
    side.postMessage = message => {
      const other = sides[1 - index];
      other.onmessage?.({ data: JSON.parse(JSON.stringify(message)) });
    };
  }
  return sides;
}

test('two baseline tabs converge through the host authority', async () => {
  const [hostChannel, guestChannel] = channelPair();
  const hostRuntime = createBaselineRuntime();
  const host = createBaselineSharing({
    runtime: hostRuntime, role: 'host', channel: hostChannel, selfId: 'host-1'
  });
  await host.toggleDoor(); // door open before the guest arrives

  const guestRuntime = createBaselineRuntime();
  const guest = createBaselineSharing({
    runtime: guestRuntime, role: 'guest', channel: guestChannel, selfId: 'guest-1'
  });
  assert.equal(guestRuntime.read(DOOR_ID).state.open, true); // late-join snapshot

  const response = await guest.toggleDoor();
  assert.equal(response.ok, true);
  assert.equal(hostRuntime.read(DOOR_ID).state.open, false);
  assert.deepEqual(guestRuntime.read(DOOR_ID), hostRuntime.read(DOOR_ID));

  await host.toggleDoor();
  assert.deepEqual(guestRuntime.read(DOOR_ID), hostRuntime.read(DOOR_ID));
});
