import assert from 'node:assert/strict';
import test from 'node:test';
import { createSharedExhibits } from '../rooms/ai-test-room/shared-exhibits.js';

function fakePair() {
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
    hostId: () => 'host-peer', members: () => ['host-peer', 'guest-peer']
  });
  return { hooksFor, mpFor };
}

test('shared exhibits converge through host authority, late join included', async () => {
  const { hooksFor, mpFor } = fakePair();
  const host = createSharedExhibits({ hooks: hooksFor(0), multiplayer: mpFor('host-peer', true) });
  host.poll();
  await host.cycle('weather-dome', 'weather');
  await host.cycle('weather-dome', 'weather');
  await host.toggle('aquarium', 'feeding');

  const guest = createSharedExhibits({ hooks: hooksFor(1), multiplayer: mpFor('guest-peer', false) });
  const seen = [];
  guest.bind('weather-dome', state => seen.push(state.weather));
  guest.poll(); // join snapshot
  assert.equal(guest.state('weather-dome').weather, 2);
  assert.equal(guest.state('aquarium').feeding, true);

  await guest.cycle('workshop', 'scene');
  await guest.cycle('workshop', 'ripple1');
  assert.equal(host.state('workshop').scene, 1);
  assert.equal(host.state('workshop').ripple1, 1);
  assert.deepEqual(guest.state('workshop'), host.state('workshop'));

  await guest.cycle('diary', 'page');
  await guest.cycle('science', 'harmonic');
  await guest.cycle('science', 'moire');
  await guest.toggle('science', 'pendulumPhase');
  assert.equal(host.state('diary').page, 1);
  assert.equal(host.state('science').harmonic, 1);
  assert.equal(host.state('science').moire, 1);
  assert.equal(host.state('science').pendulumPhase, true);
  assert.deepEqual(guest.state('science'), host.state('science'));

  await guest.cycle('globe-browser', 'season');
  assert.equal(host.state('globe-browser').season, 1);
  assert.deepEqual(guest.state('globe-browser'), host.state('globe-browser'));
  assert.ok(seen.includes(2));
});

test('shared exhibits work locally without multiplayer', async () => {
  const local = createSharedExhibits({
    hooks: { on: () => {}, emit: () => {} }, multiplayer: () => null
  });
  await local.cycle('aquarium', 'theme');
  assert.equal(local.state('aquarium').theme, 1);
});
