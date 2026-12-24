import assert from 'node:assert/strict';
import test from 'node:test';
import { createActionFinder, createActions } from '../src/interaction/actions.js';
import { createHooks, createRegistries } from '../src/plugins.js';

const setup = (reach = 1) => {
  const hooks = createHooks();
  const registries = createRegistries(hooks);
  const finder = createActionFinder({ registries, hooks, reach, distanceTo: (target) => Math.abs(target.x) });
  const add = (id, value) => registries.register('interactable', id, value);
  return { hooks, finder, add };
};
const act = (x, verb, extra = {}) => ({ target: { x }, verb, run() {}, ...extra });

test('届く距離の中で最も近い操作を選ぶ', () => {
  const { finder, add } = setup();
  add('far', { action: () => act(0.8, 'far') });
  add('near', { action: () => act(0.3, 'near') });
  add('out', { action: () => act(2, 'out') });
  assert.equal(finder.find().verb, 'near');
});

test('margin の分だけ近いとみなし、使えない操作は除く', () => {
  const { finder, add } = setup();
  add('a', { action: () => act(0.3, 'a') });
  add('b', { action: () => act(0.5, 'b', { margin: 0.4 }) });
  add('c', { action: () => act(0, 'c', { available: () => false }) });
  assert.equal(finder.find().verb, 'b');
});

test('配列で複数の操作を返せる', () => {
  const { finder, add } = setup();
  add('list', { action: () => [act(0.6, 'x'), act(0.2, 'y')] });
  assert.equal(finder.find().verb, 'y');
});

test('first は先に、override は届けばほかより優先する', () => {
  const { finder, add } = setup();
  add('near', { action: () => act(0.1, 'near') });
  add('rack', { stage: 'override', action: () => act(0.5, 'rack', { reach: 0.6 }) });
  assert.equal(finder.find().verb, 'rack');
  add('door', { stage: 'first', action: () => act(0.9, 'door') });
  assert.equal(finder.find().verb, 'door');
});

test('離れている first は、手の届く操作に優先せず自動接近の候補になる', () => {
  const { finder, add } = setup();
  add('door', { stage: 'first', action: () => act(2, 'door', { reach: 0.6, approachRange: 2.5 }) });
  assert.equal(finder.find().verb, 'door');
  add('chair', { action: () => act(0.8, 'chair') });
  assert.equal(finder.find().verb, 'chair');
});

test('first は位置を持たない操作も選べる', () => {
  const { finder, add } = setup();
  add('near', { action: () => act(0.1, 'near') });
  add('global', { stage: 'first', action: () => ({ verb: 'global', run() {} }) });
  assert.equal(finder.find().verb, 'global');
});

test('フックで取りやめと差し替えができる', () => {
  const { finder, add, hooks } = setup();
  add('a', { action: () => act(0.1, 'a') });
  const off = hooks.guard('action:find', () => false);
  assert.equal(finder.find(), null);
  off();
  hooks.filter('action:select', (best) => ({ ...best, verb: 'changed' }));
  assert.equal(finder.find().verb, 'changed');
});

test('同じ対象と文言なら案内を出し直さない', () => {
  const hooks = createHooks();
  const registries = createRegistries(hooks);
  const target = { x: 0 };
  let label = 'on';
  registries.register('interactable', 'lamp', { action: () => ({ target, verb: label, run() {} }) });
  const changes = [];
  const actions = createActions({ registries, distanceTo: () => 0, onChange: (a) => changes.push(a?.verb) });
  actions.update();
  actions.update();
  label = 'off';
  actions.update();
  assert.deepEqual(changes, ['on', 'off']);
});

test('対象の位置を毎回作り直しても、同じ位置なら案内を出し直さない', () => {
  const hooks = createHooks();
  const registries = createRegistries(hooks);
  registries.register('interactable', 'screen', { action: () => ({ target: { x: 1, z: 2 }, verb: 'play', run() {} }) });
  const changes = [];
  const actions = createActions({ registries, distanceTo: () => 0, onChange: (a) => changes.push(a?.verb) });
  actions.update();
  actions.update();
  actions.update();
  assert.deepEqual(changes, ['play']);
});

test('届かない操作は、使えるかを確かめない', () => {
  const { finder, add } = setup();
  let checked = 0;
  const available = () => {
    checked++;
    return true;
  };
  add('list', { action: () => [act(5, 'far', { available }), act(0.2, 'near', { available })] });
  assert.equal(finder.find().verb, 'near');
  assert.equal(checked, 1);
});
