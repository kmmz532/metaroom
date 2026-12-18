import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import ball from '../src/plugins/ball/index.js';
import { KICK_CONTACT, kickPose } from '../src/avatar/pose.js';
import { overlapsBoxXZ, resolveBoxXZ, resolveSphere } from '../src/player/collision.js';

const post = { minX: -0.2, maxX: 0.2, minZ: -0.2, maxZ: 0.2, round: true, height: 1 };

test('round colliders push along the radius and leave their corners free', () => {
  assert.equal(overlapsBoxXZ({ x: 0.38, z: 0.38 }, post, 0.25), false);
  const pos = { x: 0.2, z: 0.2 };
  assert.ok(resolveBoxXZ(pos, post, 0.25));
  assert.ok(Math.abs(Math.hypot(pos.x, pos.z) - 0.45) < 1e-6);
  assert.ok(Math.abs(pos.x - pos.z) < 1e-9);
  assert.equal(overlapsBoxXZ(pos, post, 0.25), false);
});

test('spheres pass over and under shapes and land on their tops', () => {
  const slab = { minX: -1, maxX: 1, minZ: -1, maxZ: 1, minY: 0.5, topY: 0.6 };
  assert.equal(resolveSphere({ x: 0, y: 0.2, z: 0 }, 0.2, slab), null);
  assert.equal(resolveSphere({ x: 0, y: 0.9, z: 0 }, 0.2, slab), null);
  const pos = { x: 0, y: 0.75, z: 0 };
  assert.deepEqual(resolveSphere(pos, 0.2, slab), { x: 0, y: 1, z: 0 });
  assert.ok(Math.abs(pos.y - 0.8) < 1e-9);
  // Embedded centres leave through the nearest face.
  const deep = { x: 0.15, y: 0.5, z: 0 };
  assert.ok(resolveSphere(deep, 0.1, post).x > 0.99);
  assert.ok(Math.abs(deep.x - 0.3) < 1e-9);
});

function setup(t, colliders = []) {
  const previous = globalThis.document;
  const context2d = new Proxy({}, { get: () => () => {}, set: () => true });
  globalThis.document = { createElement: () => ({ getContext: () => context2d }) };
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  const filters = {}, frames = [], items = {}, actor = new THREE.Group(), group = new THREE.Group();
  let holder = null;
  const context = {
    plugin: name => (name === 'portal' ? { area: () => 'yard' } : null),
    player: {
      group: actor, poseContext: () => null,
      handItems: { available: id => !holder || holder === id, claim: id => ((holder ??= id) === id), release: id => { if (holder === id) holder = null; } }
    },
    hooks: { filter: (name, fn) => { filters[name] = fn; }, on: (_name, fn) => frames.push(fn), emit() {} },
    shared: { define() {} },
    register: (_kind, id, item) => { items[id] = item; },
    onDispose() {}
  };
  ball({ group, area: 'yard', storage: { x: 0, y: 0.6, z: 1 }, bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 }, colliders: () => colliders }).setup(context);
  return { mesh: group.children[0], actor, filters, act: () => items.ball.action(), controls: () => items['ball.controls'].action(), run: seconds => { for (let i = 0; i < seconds * 60; i++) for (const fn of frames) fn(1 / 60); } };
}

test('a ball waits in its storage place and goes back there', async t => {
  const b = setup(t);
  b.run(1);
  assert.ok(Math.abs(b.mesh.position.y - 0.83) < 1e-9);
  await b.act().run();
  b.run(0.5);
  assert.notEqual(b.mesh.position.y, 0.83);
  b.actor.position.copy(b.mesh.position).setY(0);
  await b.controls().find(item => item.verb.startsWith('返す')).run();
  assert.deepEqual(b.mesh.position.toArray(), [0, 0.83, 1]);
});

test('touching the room looks around with the ball in hand; a mouse press or the action throws it', async t => {
  const b = setup(t);
  await b.act().run();
  const press = b.filters['input:primary-start'];
  assert.equal(press(false, { pointerType: 'touch' }), false);
  b.run(1);
  assert.equal(b.act().verb, '投げる');
  assert.equal(press(false, { pointerType: 'mouse' }), true);
  b.run(1);
  assert.equal(b.act().verb, '拾う');
});

test('a thrown ball bounces off a wall, stays in bounds and comes to rest on the ground', async t => {
  const b = setup(t, [{ minX: -1, maxX: 1, minZ: 2, maxZ: 2.2 }]);
  await b.act().run();
  await b.act().run();
  for (let i = 0; i < 600; i++) {
    b.run(1 / 60);
    assert.ok(Math.abs(b.mesh.position.x) <= 5 && Math.abs(b.mesh.position.z) <= 5);
    if (Math.abs(b.mesh.position.x) < 1) assert.ok(b.mesh.position.z < 2 - 0.23 + 1e-6);
  }
  assert.ok(Math.abs(b.mesh.position.y - 0.23) < 1e-6);
});

test('a kick swings the leg and the ball leaves when the foot reaches it', async t => {
  const b = setup(t);
  const phase = () => b.filters['player:pose-context']({}).ballKick;
  await b.controls().find(item => item.verb.startsWith('蹴る')).run();
  b.run(0.2);
  assert.ok(phase() > 0 && phase() < KICK_CONTACT);
  assert.deepEqual(b.mesh.position.toArray(), [0, 0.83, 1]);
  b.run(0.1);
  assert.ok(phase() > KICK_CONTACT);
  assert.ok(b.mesh.position.z > 1);
  b.run(0.5);
  assert.equal(phase(), 0);
});

test('the kicking leg draws back, swings through and returns', () => {
  assert.ok(kickPose(0.28).hip < 0 && kickPose(0.28).knee > 1);
  assert.ok(kickPose(0.6).hip > 1);
  assert.equal(kickPose(0).weight, 0);
  assert.equal(kickPose(1).weight, 0);
  assert.equal(kickPose(undefined).weight, 0);
});
