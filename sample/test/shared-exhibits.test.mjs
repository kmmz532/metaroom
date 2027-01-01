import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoom } from '../../test/support/entity-room.mjs';
import { createSharedExhibits } from '../rooms/ai-test-room/shared-exhibits.js';

const party = options => createRoom((_place, one) => {
  one.exhibits = createSharedExhibits({ entities: one.service });
}, options);

test('exhibits converge for the host, a guest and a late guest', () => {
  const room = party();
  room.host.exhibits.cycle('weather-dome', 'weather');
  room.host.exhibits.cycle('aquarium', 'theme');
  room.run(20);
  const guest = room.screens.a.exhibits;
  assert.equal(guest.state('weather-dome').weather, 1);
  assert.equal(guest.state('aquarium').theme, 1);

  guest.cycle('globe-browser', 'season');
  guest.cycle('globe-browser', 'city');
  guest.cycle('new-year-tree', 'lightMode');
  room.run(20);
  const late = room.join('late').exhibits;
  room.run(40);
  for (const id of ['weather-dome', 'aquarium', 'globe-browser', 'new-year-tree']) {
    assert.deepEqual({ ...guest.state(id) }, { ...room.host.exhibits.state(id) });
    assert.deepEqual({ ...late.state(id) }, { ...room.host.exhibits.state(id) });
  }
  assert.equal(late.state('globe-browser').city, 1);
  assert.equal(late.state('new-year-tree').lightMode, 1);
});

test('a binding is applied at once and on every change, and modes wrap around', () => {
  const room = party();
  const seen = [];
  room.host.exhibits.bind('new-year-tree', state => seen.push(state.lightMode));
  for (let i = 0; i < 4; i++) { room.host.exhibits.cycle('new-year-tree', 'lightMode'); room.run(1); }
  assert.deepEqual(seen, [0, 1, 2, 3, 0]);
});

test('an unknown field is refused and changes nothing', async () => {
  const room = party();
  const results = [room.host.exhibits.cycle('new-year-tree', 'unknown'), room.host.exhibits.toggle('new-year-tree', 'lightMode')];
  room.run(1);
  for (const { ok } of await Promise.all(results)) assert.equal(ok, false);
  assert.equal(room.host.exhibits.state('new-year-tree').lightMode, 0);
});
