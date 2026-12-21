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

import { createBaselineP2pSharing } from '../experiments/v2-baseline/sharing.js';

test('p2p sharing joins on connection and converges through multiplayer hooks', async () => {
  // Fake multiplayer hooks: send on one side is event on the other.
  const sides = [{ handlers: [] }, { handlers: [] }];
  const hooksFor = index => ({
    on: (name, handler) => sides[index].handlers.push([name, handler]),
    emit: (name, eventName, data) => {
      if (name !== 'multiplayer:send') return;
      const from = index === 0 ? 'host-peer' : 'guest-peer';
      for (const [hook, handler] of sides[1 - index].handlers)
        if (hook === 'multiplayer:event')
          handler(eventName, JSON.parse(JSON.stringify(data)), { id: from });
    }
  });
  const mpFor = (selfId, isHost) => () => ({
    isConnected: () => true, isHost: () => isHost, selfId: () => selfId,
    hostId: () => 'host-peer',
    members: () => ['host-peer', 'guest-peer']
  });
  const hostRuntime = createBaselineRuntime();
  const host = createBaselineP2pSharing({
    runtime: hostRuntime, hooks: hooksFor(0), multiplayer: mpFor('host-peer', true)
  });
  host.poll();
  await host.toggleDoor();

  const guestRuntime = createBaselineRuntime();
  const guest = createBaselineP2pSharing({
    runtime: guestRuntime, hooks: hooksFor(1), multiplayer: mpFor('guest-peer', false)
  });
  guest.poll(); // late join from host snapshot
  assert.equal(guestRuntime.read(DOOR_ID).state.open, true);
  const response = await guest.toggleDoor();
  assert.equal(response.ok, true);
  assert.deepEqual(guestRuntime.read(DOOR_ID), hostRuntime.read(DOOR_ID));
});

test('host departure ends the guest session instead of hanging or diverging', async () => {
  const sides = [{ handlers: [] }, { handlers: [] }];
  const hooksFor = index => ({
    on: (name, handler) => sides[index].handlers.push([name, handler]),
    emit: (name, eventName, data) => {
      if (name !== 'multiplayer:send') return;
      const from = index === 0 ? 'host-peer' : 'guest-peer';
      for (const [hook, handler] of sides[1 - index].handlers)
        if (hook === 'multiplayer:event')
          handler(eventName, JSON.parse(JSON.stringify(data)), { id: from });
    }
  });
  let guestConnected = true;
  const host = createBaselineP2pSharing({
    runtime: createBaselineRuntime(), hooks: hooksFor(0),
    multiplayer: () => ({
      isConnected: () => true, isHost: () => true, selfId: () => 'host-peer',
      hostId: () => 'host-peer', members: () => ['host-peer', 'guest-peer']
    })
  });
  host.poll();
  let sessionEnded = false;
  const guest = createBaselineP2pSharing({
    runtime: createBaselineRuntime(), hooks: hooksFor(1),
    multiplayer: () => ({
      isConnected: () => guestConnected, isHost: () => false,
      selfId: () => 'guest-peer', hostId: () => guestConnected ? 'host-peer' : null,
      members: () => ['host-peer', 'guest-peer']
    }),
    onSessionEnd: () => { sessionEnded = true; }
  });
  guest.poll();
  assert.equal((await guest.toggleDoor()).ok, true);

  guestConnected = false; // host closed the tab / transport dropped
  guest.poll();
  assert.equal(sessionEnded, true);
  const refused = await guest.toggleDoor();
  assert.equal(refused.ok, false);
  assert.equal(refused.code, 'host-left');
});

test('guest rejoins after host departure as a new session from snapshot', async () => {
  const sides = [{ handlers: [] }, { handlers: [] }];
  const hooksFor = index => ({
    on: (name, handler) => sides[index].handlers.push([name, handler]),
    emit: (name, eventName, data) => {
      if (name !== 'multiplayer:send') return;
      const from = index === 0 ? 'host-peer' : 'guest-peer';
      for (const [hook, handler] of sides[1 - index].handlers)
        if (hook === 'multiplayer:event')
          handler(eventName, JSON.parse(JSON.stringify(data)), { id: from });
    }
  });
  const hostRuntime = createBaselineRuntime();
  const host = createBaselineP2pSharing({
    runtime: hostRuntime, hooks: hooksFor(0),
    multiplayer: () => ({
      isConnected: () => true, isHost: () => true, selfId: () => 'host-peer',
      hostId: () => 'host-peer', members: () => ['host-peer', 'guest-peer']
    })
  });
  host.poll();
  await host.toggleDoor(); // open

  let guestConnected = true;
  const guestMp = () => ({
    isConnected: () => guestConnected, isHost: () => false,
    selfId: () => 'guest-peer', hostId: () => guestConnected ? 'host-peer' : null,
    members: () => ['host-peer', 'guest-peer']
  });
  const guest = createBaselineP2pSharing({
    runtime: createBaselineRuntime(), hooks: hooksFor(1), multiplayer: guestMp
  });
  guest.poll();
  guestConnected = false;
  guest.poll(); // session ended
  assert.equal((await guest.toggleDoor()).code, 'host-left');

  // Rejoin: a fresh wrapper/runtime is a new session; the snapshot carries
  // the current door state and actions converge again.
  guestConnected = true;
  const rejoinedRuntime = createBaselineRuntime();
  const rejoined = createBaselineP2pSharing({
    runtime: rejoinedRuntime, hooks: hooksFor(1), multiplayer: guestMp
  });
  rejoined.poll();
  assert.equal(rejoinedRuntime.read(DOOR_ID).state.open, true);
  assert.equal((await rejoined.toggleDoor()).ok, true);
  assert.deepEqual(rejoinedRuntime.read(DOOR_ID), hostRuntime.read(DOOR_ID));
});
