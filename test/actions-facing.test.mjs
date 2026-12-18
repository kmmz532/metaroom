import assert from 'node:assert/strict';
import test from 'node:test';
import { createActionFinder } from '../src/interaction/actions.js';

const registries = (actions) => ({ of: () => new Map([['a', { action: () => actions }]]) });

test('a slightly farther action in front wins over a nearer one behind', () => {
  const front = { target: { x: 0, z: 1 }, verb: 'front', run() {} };
  const back = { target: { x: 0, z: -0.8 }, verb: 'back', run() {} };
  const finder = createActionFinder({
    registries: registries([back, front]),
    reach: 2,
    distanceTo: (t) => Math.hypot(t.x, t.z),
    facing: (t) => Math.sign(t.z)
  });
  assert.equal(finder.find(), front);
});

test('without facing, the nearest action wins', () => {
  const front = { target: { x: 0, z: 1 }, verb: 'front', run() {} };
  const back = { target: { x: 0, z: -0.8 }, verb: 'back', run() {} };
  const finder = createActionFinder({ registries: registries([back, front]), reach: 2, distanceTo: (t) => Math.hypot(t.x, t.z) });
  assert.equal(finder.find(), back);
});
