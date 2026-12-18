import assert from 'node:assert/strict';
import test from 'node:test';
import { createPluginHost } from '../src/plugins.js';
import { buildArea } from '../src/world/area-build.js';
import { createAreas } from '../src/world/areas.js';

function area() {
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
  const garden = area();
  assert.equal(buildArea(garden, 0), false);
  assert.deepEqual(garden.boxes, ['a']);
  assert.equal(buildArea(garden), true);
  assert.equal(buildArea(garden), true);
  assert.deepEqual(garden.boxes, ['a', 'b', 'c']);
});

test('finishes the rest when the player enters, and leaves other areas alone', () => {
  const host = createPluginHost({});
  let here = 'room';
  const areas = createAreas(host, { current: () => here });
  const garden = area();
  const other = area();
  host.registries.register('area', 'room', {});
  host.registries.register('area', 'garden', garden);
  host.registries.register('area', 'other', other);
  buildArea(garden, 0);
  areas.updateVisibility();
  assert.deepEqual(garden.boxes, ['a']);
  here = 'garden';
  assert.deepEqual(areas.colliders(), ['a', 'b', 'c']);
  areas.updateVisibility();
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
  assert.equal(buildArea(broken), true);
  assert.equal(buildArea(broken), true);
});
