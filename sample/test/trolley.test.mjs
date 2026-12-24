import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import * as THREE from 'three';

registerHooks({
  load: (url, context, next) => {
    if (url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    return next(url, url.endsWith('.json') ? { ...context, importAttributes: { type: 'json' } } : context);
  }
});
const { default: trolley } = await import('../plugins/trolley/index.js');
const { createEntityService } = await import('../../src/world/entity/entity-service.js');
const { createHooks, createRegistries } = await import('../../src/plugins.js');

function setup() {
  globalThis.document = {
    createElement: () => {
      const ctx = new Proxy({}, { get: (t, k) => t[k] ?? ((...a) => k === 'getImageData' || k === 'createImageData' ? { data: new Uint8ClampedArray(a[2] * a[3] * 4 || a[0] * a[1] * 4) } : { addColorStop() {} }) });
      return { width: 0, height: 0, getContext: () => ctx };
    }
  };
  const hooks = createHooks();
  const registries = createRegistries(hooks);
  const group = new THREE.Group();
  const player = { group: new THREE.Group(), poseContext: () => null };
  player.group.position.set(-6, 0, -29);
  const entities = createEntityService({ hooks, registries, scene: group, player: () => player });
  const api = trolley({ group }).setup({ hooks, register: registries.register, entities, onDispose() {} });
  const seats = [...registries.of('seat').values()].map(({ seat }) => seat);
  return {
    api, hooks, seats, group,
    move: (forward) => hooks.applyFilters('input:move', { forward, right: 0 }),
    prompt: () => [registries.of('interactable').get('entities').action()].flat()[0],
    run: (seconds) => {
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        hooks.emit('simulation:tick', 1 / 60);
        hooks.emit('frame', 1 / 60);
      }
    }
  };
}

test('座っている間、歩行入力の前後でトロッコが進み、入力を戻すと止まる', () => {
  const { api, hooks, seats, move, run, group } = setup();
  // 座っていないときは歩行入力をそのまま通し、トロッコは動かない
  assert.deepEqual(move(1), { forward: 1, right: 0 });
  run(0.1);
  assert.equal(api.isRunning(), false);
  hooks.emit('player:seated', seats[0]);
  // スティック前（スマホ）: 歩行としては止め、トロッコが前へ
  assert.deepEqual(move(1), { forward: 0, right: 0 });
  run(1);
  assert.equal(api.isRunning(), true);
  assert.ok(Math.abs(api.position() + 6 - 1.2) < 0.1);
  // スティックを戻すと止まる
  move(0);
  run(1);
  assert.equal(api.isRunning(), false);
  // 車輪は移動量ぶん転がり（前進で角度が減る）、座席は車体に付いて動く
  const cart = group.children.find((child) => child.wheels);
  assert.ok(Math.abs(cart.position.x - api.position()) < 1e-6);
  assert.ok(Math.abs(cart.wheels[0].rotation.z + (api.position() + 6) / 0.17) < 1e-6);
  assert.ok(Math.abs(seats[0].x - (api.position() - 0.35)) < 1e-6);
  // スティック後ろで後退し、座席の向きも変わる
  const before = api.position();
  move(-1);
  run(0.5);
  assert.ok(api.position() < before);
  assert.ok(Math.abs(seats[0].faceYaw + Math.PI / 2) < 1e-9);
});

test('立つと止まり、歩行入力で動かなくなる', () => {
  const { api, hooks, seats, move, run } = setup();
  hooks.emit('player:seated', seats[1]);
  move(1);
  run(0.1);
  assert.equal(api.isRunning(), true);
  hooks.emit('player:stood');
  run(0.1);
  assert.equal(api.isRunning(), false);
  assert.deepEqual(move(1), { forward: 1, right: 0 });
  run(0.1);
  assert.equal(api.isRunning(), false);
});

test('発車の操作で往復し、端で折り返す', () => {
  const { api, prompt, run } = setup();
  run(0.1);
  assert.equal(prompt().verb, 'trolley.start');
  prompt().run();
  run(10.4);
  assert.equal(prompt().verb, 'trolley.stop');
  assert.ok(api.position() < 6 && api.position() > 0);
  const before = api.position();
  run(0.5);
  assert.ok(api.position() < before);
});

test('枕木はInstancedMeshでまとめて描く', () => {
  const { group } = setup();
  const instanced = [];
  group.traverse((obj) => { if (obj.isInstancedMesh) instanced.push(obj); });
  assert.equal(instanced.length, 1);
  assert.ok(instanced[0].count > 20);
});
