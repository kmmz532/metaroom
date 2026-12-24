import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import ball from '../src/plugins/ball/index.js';
import { createActionFinder } from '../src/interaction/actions.js';
import { createHooks, createRegistries } from '../src/plugins.js';
import { createEntityService } from '../src/world/entity/entity-service.js';
import { KICK_CONTACT, kickPose, kickReach } from '../src/avatar/pose.js';
import { overlapsBoxXZ, resolveBoxXZ, resolveSphere } from '../src/physics/collision.js';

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

function setup(t, colliders = [], storage = { x: 0, y: 0.6, z: 1 }, resolveCollisions = () => {}) {
  const previous = globalThis.document;
  const context2d = new Proxy({}, { get: () => () => {}, set: () => true });
  globalThis.document = { createElement: () => ({ getContext: () => context2d }) };
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  const actor = new THREE.Group(), group = new THREE.Group(), hooks = createHooks(), registries = createRegistries(hooks);
  let holder = null;
  const player = {
    group: actor, poseContext: () => null, movement: { isProne: () => false, jump: { active: false }, resolveCollisions },
    handItems: { available: id => !holder || holder === id, claim: id => ((holder ??= id) === id), release: id => { if (holder === id) holder = null; } }
  };
  const context = {
    plugin: name => (name === 'portal' ? { room: () => 'yard' } : null), player, hooks,
    entities: createEntityService({ hooks, registries, scene: group, player: () => player }),
    register: registries.register, onDispose() {}
  };
  const api = ball({ group, room: 'yard', storage, bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 }, colliders: () => colliders }).setup(context);
  const kicking = registries.of('movement').get('ball.kick');
  const item = registries.of('interactable').get('ball');
  return {
    mesh: group.children[0], actor, item, kicking, api, act: () => item.action(),
    filter: (name, ...args) => hooks.applyFilters(name, ...args),
    kick: () => { const action = item.action(); assert.equal(action.verb, '蹴る'); action.run(); },
    run: seconds => {
      for (let i = 0; i < seconds * 60; i++) {
        if (kicking.active()) kicking.update(1 / 60);
        hooks.emit('simulation:tick', 1 / 60);
        hooks.emit('frame', 1 / 60);
      }
    }
  };
}
// 操作して、結果が画面に出るまで進める
const use = async (b) => { const done = b.act().run(); b.run(0.1); await done; b.run(1 / 60); };

test('a ball waits in its storage place and goes back there', async t => {
  const b = setup(t);
  b.run(1);
  assert.ok(Math.abs(b.mesh.position.y - 0.83) < 1e-9);
  await use(b);
  b.run(0.5);
  assert.notEqual(b.mesh.position.y, 0.83);
  assert.equal(b.act().verb, '返す');
  await use(b);
  assert.deepEqual(b.mesh.position.toArray(), [0, 0.83, 1]);
});

test('touching the room looks around with the ball in hand; a mouse press or the action throws it', async t => {
  const b = setup(t);
  await use(b);
  b.actor.position.z = -1;
  const press = (handled, event) => b.filter('input:primary-start', handled, event);
  assert.equal(press(false, { pointerType: 'touch' }), false);
  b.run(1);
  assert.equal(b.act().verb, '投げる');
  assert.equal(press(false, { pointerType: 'mouse' }), true);
  b.run(1);
  assert.equal(b.act().verb, '拾う');
});

test('a thrown ball bounces off a wall, stays in bounds and comes to rest on the ground', async t => {
  const b = setup(t, [{ minX: -1, maxX: 1, minZ: 2, maxZ: 2.2 }]);
  await use(b);
  b.actor.position.z = -1;
  await use(b);
  for (let i = 0; i < 600; i++) {
    b.run(1 / 60);
    assert.ok(Math.abs(b.mesh.position.x) <= 5 && Math.abs(b.mesh.position.z) <= 5);
    if (Math.abs(b.mesh.position.x) < 1) assert.ok(b.mesh.position.z < 2 - 0.23 + 1e-6);
  }
  assert.ok(Math.abs(b.mesh.position.y - 0.23) < 1e-6);
});

for (const [name, x, z, yaw] of [['ahead', 0, 1.4, 0], ['far away', 0.5, 2.8, 0], ['behind', 0, -1.4, 0], ['beside', 1.2, 0, 0], ['near', 0, 0.95, 0]])
  test(`a kick steps up to a ball ${name} and the foot meets it`, async t => {
    const b = setup(t, [], { x, z });
    b.actor.rotation.y = yaw;
    const phase = () => b.filter('player:pose-context', {}).ballKick;
    b.kick();
    const start = b.mesh.position.clone();
    let contact = null;
    for (let i = 0; i < 120 && !contact; i++) {
      b.run(1 / 60);
      if (b.mesh.position.distanceTo(start) > 0.01) contact = phase();
    }
    assert.ok(contact >= KICK_CONTACT && contact < KICK_CONTACT + 0.13);
    // Foot position at contact: straight ahead of the hip, on the right side.
    const heading = b.actor.rotation.y, reach = kickReach();
    const foot = new THREE.Vector3(
      b.actor.position.x + Math.sin(heading) * reach - Math.cos(heading) * 0.07, start.y,
      b.actor.position.z + Math.cos(heading) * reach + Math.sin(heading) * 0.07);
    const gap = foot.distanceTo(start) - 0.23;
    assert.ok(Math.abs(gap) < 0.1, `gap ${gap}`);
    const away = b.mesh.position.clone().sub(start).setY(0).normalize();
    assert.ok(away.dot(new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading))) > 0.97);
    b.run(0.6);
    assert.equal(phase(), 0);
    assert.equal(b.kicking.active(), false);
  });

test('the prompt offers the kick from 0.9 m to 3 m and the pick-up closer in', t => {
  const b = setup(t, [], { x: 0, z: 0 });
  const registries = createRegistries();
  registries.register('interactable', 'ball', b.item);
  const finder = createActionFinder({
    registries,
    distanceTo: p => Math.hypot(p.x - b.actor.position.x, p.z - b.actor.position.z),
    reach: 1.5
  });
  const verbAt = z => { b.actor.position.z = -z; return finder.find()?.verb ?? null; };
  assert.equal(verbAt(0.6), '拾う');
  for (const z of [1, 1.5, 2, 2.9]) assert.match(verbAt(z), /^蹴る$/);
  assert.equal(verbAt(3.1), null);
});

test('a ball on a rack cannot be kicked, and an unreachable one stays put', async t => {
  assert.equal(setup(t).act().verb, '拾う');
  const b = setup(t, [], { x: 0, z: 1.5 }, () => b.actor.position.set(0, 0, 0));
  b.kick();
  b.run(2.5);
  assert.deepEqual(b.mesh.position.toArray(), [0, 0.23, 1.5]);
  assert.equal(b.kicking.active(), false);
});

test('the kicking leg draws back, swings through and returns', () => {
  assert.ok(kickPose(0.28).hip < 0 && kickPose(0.28).knee > 1);
  assert.ok(kickPose(0.6).hip > 1);
  assert.equal(kickPose(0).weight, 0);
  assert.equal(kickPose(1).weight, 0);
  assert.equal(kickPose(undefined).weight, 0);
});

test('another character can send a loose ball off, but not a stored or held one', async t => {
  const b = setup(t, [], { x: 0, z: 2 });
  assert.equal(await b.api.strike(0, 4), false);
  b.actor.position.z = 1.5;
  await use(b);
  assert.equal(await b.api.strike(0, 4), false);
  b.actor.position.z = 0;
  b.run(0.5);
  await use(b);
  b.run(1);
  await null; // 投げる操作の完了を待つ
  assert.equal(b.api.loose(), true);
  const struck = b.api.strike(Math.PI / 2, 4);
  b.run(1 / 30);
  assert.equal(await struck, true);
  assert.ok(Math.abs(b.api.velocity.x - 4) < 0.4);
});
