import assert from 'node:assert/strict';
import test from 'node:test';
import { createPluginHost } from '../src/plugins.js';
import { buildRoom } from '../src/world/area-build.js';
import { createRooms } from '../src/world/areas.js';

function room() {
  const boxes = [];
  return {
    boxes,
    group: { visible: false },
    colliders: () => boxes,
    *build() {
      for (const box of ['a', 'b', 'c']) {
        boxes.push(box);
        yield;
      }
    }
  };
}

test('builds one step at a time within the budget and only once', () => {
  const garden = room();
  assert.equal(buildRoom(garden, 0), false);
  assert.deepEqual(garden.boxes, ['a']);
  assert.equal(buildRoom(garden), true);
  assert.equal(buildRoom(garden), true);
  assert.deepEqual(garden.boxes, ['a', 'b', 'c']);
});

test('finishes the rest when the player enters, and leaves other rooms alone', () => {
  const host = createPluginHost({});
  let here = 'room';
  const rooms = createRooms(host, { current: () => here });
  const garden = room();
  const other = room();
  host.registries.register('room', 'room', {});
  host.registries.register('room', 'garden', garden);
  host.registries.register('room', 'other', other);
  buildRoom(garden, 0);
  rooms.updateVisibility();
  assert.deepEqual(garden.boxes, ['a']);
  here = 'garden';
  assert.deepEqual(rooms.colliders(), ['a', 'b', 'c']);
  rooms.updateVisibility();
  assert.equal(garden.group.visible, true);
  assert.deepEqual(other.boxes, []);
});

test('keeps what was built when a step fails', (t) => {
  t.mock.method(console, 'warn', () => {});
  const broken = {
    *build() {
      yield;
      throw new Error('broken');
    }
  };
  assert.equal(buildRoom(broken), true);
  assert.equal(buildRoom(broken), true);
});
