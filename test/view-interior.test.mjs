import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createHooks, createRegistries } from '../src/plugins.js';
import { EntityObject } from '../src/world/entity/entity-object.js';
import { createEntityService } from '../src/world/entity/entity-service.js';
import { ObjectView } from '../src/world/entity/object-view.js';

const near = (actual, expected) => actual.toArray().forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-6, `${actual.toArray()} / ${expected}`));

function setup(yaw = 0) {
  const hooks = createHooks(), scene = new THREE.Scene(), group = new THREE.Group();
  const service = createEntityService({ hooks, registries: createRegistries(hooks), scene, player: () => ({ group }) });
  const car = new EntityObject(), view = new ObjectView(car);
  view.interior({ size: [6, 2, 3], at: [0, 1, 0] });
  const remove = service.place('car', car, { position: [10, 0, 0], yaw, view });
  const clamp = (camera, head) => hooks.applyFilters('camera:clamp', new THREE.Vector3(...camera), new THREE.Vector3(...head));
  return { view, remove, clamp };
}

test('中にいる間だけ、カメラを範囲の中に収める', () => {
  const { view, remove, clamp } = setup();
  near(clamp([10, 5, 4], [10, 2.5, 0]), [10, 2.9, 1.4]);
  near(clamp([11, 2, 1], [10, 2.5, 0]), [11, 2, 1]);
  near(clamp([10, 5, 4], [10, 2.5, 2]), [10, 5, 4]); // 外にいる
  view.position.x += 20; // 走った後
  near(clamp([30, 5, 4], [30, 2.5, 0]), [30, 2.9, 1.4]);
  view.visible = false;
  near(clamp([30, 5, 4], [30, 2.5, 0]), [30, 5, 4]);
  view.visible = true;
  remove();
  near(clamp([30, 5, 4], [30, 2.5, 0]), [30, 5, 4]);
});

test('回した物では、範囲も一緒に回る', () => {
  const { clamp } = setup(Math.PI / 2);
  near(clamp([14, 2, 5], [10, 2.5, 2]), [11.4, 2, 2.9]);
});

test('大きさの誤りを知らせる', () => {
  const view = new ObjectView(new EntityObject());
  assert.throws(() => view.interior({ size: [6, 0, 3] }), /size/);
  assert.throws(() => view.interior({ size: [6, 2, 3], at: [0, 1] }), /at/);
  assert.throws(() => view.interior({ size: [6, 2, 3], width: 1 }), /width/);
});

test('loopSound は、音量0と、物を取り除いたときに止める', () => {
  const hooks = createHooks(), group = new THREE.Group(), heard = [];
  hooks.on('object:sound', ({ sound, loop }) => heard.push([sound, loop.volume]));
  const service = createEntityService({ hooks, registries: createRegistries(hooks), scene: new THREE.Scene(), player: () => ({ group }) });
  const car = new EntityObject(), view = new ObjectView(car), remove = service.place('car', car, { view });
  view.loopSound('audio/rumble', { volume: 0 }); // 鳴っていない
  view.loopSound('audio/rumble', { volume: 0.5 });
  view.loopSound('audio/rumble', { volume: 0 });
  view.loopSound('audio/motor:9');
  remove();
  assert.deepEqual(heard, [['audio/rumble', 0.5], ['audio/rumble', 0], ['audio/motor:9', 1], ['audio/motor:9', 0]]);
  assert.throws(() => view.loopSound('audio/rumble', { rate: 0 }), /rate/);
});
