import assert from 'node:assert/strict';
import test from 'node:test';
import { createActionFinder } from '../src/interaction/actions.js';
import { createRegistries } from '../src/plugins.js';

const registered = (entries) => {
  const registries = createRegistries();
  for (const [id, entry] of entries) registries.register('interactable', id, entry);
  return registries;
};
const registries = (actions) => registered([['a', { action: () => actions }]]);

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

test('a directly reachable action wins over an approaching action even when facing away', () => {
  const direct = { target: { x: 0, z: -1 }, verb: 'direct', run() {} };
  const approach = { target: { x: 0, z: 1.6 }, verb: 'approach', run() {} };
  const finder = createActionFinder({
    registries: registries([approach, direct]),
    reach: 1.5,
    approachRange: 2.5,
    distanceTo: (target) => Math.hypot(target.x, target.z),
    facing: (target) => Math.sign(target.z)
  });
  assert.equal(finder.find(), direct);
});

test('a directly reachable fallback wins over a distant ordinary action', () => {
  const direct = { target: { x: 0, z: -1.6 }, margin: 0.5, verb: 'fallback', run() {} };
  const approach = { target: { x: 0, z: 1.6 }, verb: 'approach', run() {} };
  const entries = new Map([
    ['ordinary', { action: () => approach }],
    ['fallback', { stage: 'fallback', action: () => direct }]
  ]);
  const finder = createActionFinder({
    registries: registered(entries),
    reach: 1.2,
    approachRange: 2.5,
    distanceTo: (target) => Math.hypot(target.x, target.z)
  });
  assert.equal(finder.find(), direct);
  direct.approach = false;
  direct.target.z = -2;
  assert.equal(finder.find(), approach);
});

test('ordinary direct actions retain priority over direct fallback actions', () => {
  const fallback = { target: { x: 0, z: 0.2 }, verb: 'fallback', run() {} };
  const direct = { target: { x: 0, z: -1.3 }, reach: 1.4, verb: 'direct', run() {} };
  const entries = new Map([
    ['fallback', { stage: 'fallback', action: () => fallback }],
    ['ordinary', { action: () => direct }]
  ]);
  const finder = createActionFinder({
    registries: registered(entries),
    reach: 1.2,
    approachRange: 2.5,
    distanceTo: (target) => Math.hypot(target.x, target.z)
  });
  assert.equal(finder.find(), direct);
});

test('last is chosen only when nothing else is reachable or approachable', () => {
  const last = { target: { x: 0, z: 0.2 }, verb: 'last', run() {} };
  const object = { target: { x: 0, z: -2 }, verb: 'object', run() {} };
  const entries = new Map([['last', { stage: 'last', action: () => last }], ['object', { action: () => object }]]);
  const finder = createActionFinder({
    registries: registered(entries), reach: 1.2, approachRange: 2.5, distanceTo: (target) => Math.hypot(target.x, target.z)
  });
  assert.equal(finder.find(), object);
  object.target.z = -9;
  assert.equal(finder.find(), last);
});
