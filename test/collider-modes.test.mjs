// 当たり判定の設計: StaticObject は硬い（hard）が原則、AvatarEntity は柔らかい
// （soft）が既定で個体・部屋で切れる、EntityObject は物ごとに
// 'soft'・'hard'・'none' を設計できる。
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createCreatorApi } from '../src/creator-api.js';
import { resolveColliderXZ } from '../src/physics/collision.js';
import { createHooks, createRegistries } from '../src/plugins.js';
import { AvatarEntity } from '../src/player/avatar-entity.js';
import { resolveAvatarPush } from '../src/player/avatar-push.js';
import { createEntityService } from '../src/world/entity/entity-service.js';
import { EntityWorld } from '../src/world/entity/entity-world.js';
import { EntityObject } from '../src/world/entity/entity-object.js';

const box = (extra = {}) => ({ minX: -0.3, maxX: 0.3, minZ: -0.3, maxZ: 0.3, round: true, ...extra });

test('hard fully blocks, soft yields partway and pushes the other body', () => {
  // hard: めり込みを全部押し戻す（半径0.35 + 相手0.3 = 0.65 まで離れる）
  const hardPos = { x: 0.4, z: 0 };
  assert.equal(resolveColliderXZ(hardPos, box({ mode: 'hard' }), 0.35), true);
  assert.ok(Math.abs(hardPos.x - 0.65) < 1e-6);

  // soft: 押し戻しは半分だけ。残りは相手が反対へ押される
  const pushed = [];
  const softPos = { x: 0.4, z: 0 };
  const soft = box({ mode: 'soft', softness: 0.5, push: (dx, dz) => pushed.push([dx, dz]) });
  assert.equal(resolveColliderXZ(softPos, soft, 0.35), true);
  assert.ok(Math.abs(softPos.x - 0.525) < 1e-6);
  assert.equal(pushed.length, 1);
  assert.ok(Math.abs(pushed[0][0] + 0.125) < 1e-6);

  // soft で相手が動けない場合も、繰り返せばすり抜けられる（完全には塞がない）
  const squeeze = { x: 0.4, z: 0 };
  for (let i = 0; i < 20; i++) resolveColliderXZ(squeeze, box({ mode: 'soft', softness: 0.5 }), 0.35);
  assert.ok(squeeze.x > 0.6);
});

function setup() {
  const scene = new THREE.Scene();
  const hooks = createHooks();
  const registries = createRegistries(hooks);
  const api = createCreatorApi({ scene, hooks, registries });
  const colliders = (room) => hooks.applyFilters('player:colliders', [], { room });
  return { scene, hooks, registries, api, colliders };
}

test('AvatarEntity body is soft by default, pushable, and removed with the body', () => {
  const { api, colliders } = setup();
  const npc = new AvatarEntity({ name: '案内人', position: [0, 0, 0] });
  assert.equal(npc.colliderMode, 'soft');
  api.objects.add(npc);
  const list = colliders();
  assert.equal(list.length, 1);
  assert.equal(list[0].mode, 'soft');
  assert.equal(list[0].blocksInteraction, false);

  // プレイヤーが押し込むと、NPCも押されて動く
  const pos = { x: 0.4, z: 0 };
  resolveColliderXZ(pos, list[0], 0.35);
  assert.ok(pos.x > 0.4 && pos.x < 0.65);
  assert.ok(npc.position.x < 0);

  api.objects.remove(npc);
  assert.equal(colliders().length, 0);
});

test('a pushed AvatarEntity stops at hard room colliders and room bounds', () => {
  const npc = new AvatarEntity({
    position: [0, 0, 0],
    collider: { mode: 'soft', radius: 0.3, height: 1.7, softness: 0.5 }
  });
  const collider = npc.bodyCollider();
  const wall = { minX: 0.7, maxX: 1.2, minZ: -1, maxZ: 1, height: 3 };
  const clampToRoom = (position, radius) => {
    position.x = Math.max(-2 + radius, Math.min(2 - radius, position.x));
    position.z = Math.max(-2 + radius, Math.min(2 - radius, position.z));
    return true;
  };
  assert.equal(resolveAvatarPush(npc, 1.4, 0, {
    collider, colliders: () => [collider, wall], clampToRoom
  }), true);
  assert.ok(npc.position.x <= wall.minX - 0.3 + 1e-6, `NPC stopped at wall: ${npc.position.x}`);
  assert.ok(npc.position.x >= 0, 'the NPC can still be pushed up to the wall');

  const bounded = new AvatarEntity({
    position: [0, 0, 0],
    collider: { mode: 'soft', radius: 0.3, height: 1.7 }
  });
  assert.equal(resolveAvatarPush(bounded, 5, 0, {
    collider: bounded.bodyCollider(), colliders: () => [], clampToRoom
  }), true);
  assert.ok(Math.abs(bounded.position.x - 1.7) < 1e-6, 'the body stays inside the room bounds');
  npc.dispose();
  bounded.dispose();
});

test('AvatarEntity passes the Player push resolver through its collider hook', () => {
  const hooks = createHooks();
  const npc = new AvatarEntity({ position: [0, 0, 0] });
  npc.registerBodyCollider(hooks);
  let received = null;
  const [collider] = hooks.applyFilters('player:colliders', [], {
    room: 'hall',
    resolveAvatarPush: (...args) => { received = args; }
  });
  collider.push(-0.2, 0.1);
  assert.equal(received[0], npc);
  assert.equal(received[1], -0.2);
  assert.equal(received[2], 0.1);
  assert.equal(received[3], collider);
  assert.deepEqual(npc.position.toArray(), [0, 0, 0]);
  npc.dispose();
});

test('AvatarEntity collider can be turned off per body and per room', () => {
  const { api, registries, colliders } = setup();
  registries.register('room', 'quiet', { avatarCollision: 'none' });
  registries.register('room', 'strict', { avatarCollision: 'hard' });

  const npc = new AvatarEntity({ position: [0, 0, 0] });
  api.objects.add(npc);
  assert.equal(colliders('quiet').length, 0);
  assert.equal(colliders('strict')[0].mode, 'hard');
  assert.equal(colliders('elsewhere')[0].mode, 'soft');
  api.objects.remove(npc);

  // 個体の指定が部屋より勝つ
  const ghost = new AvatarEntity({ position: [0, 0, 0], collider: false });
  api.objects.add(ghost);
  assert.equal(colliders('strict').length, 0);
  ghost.setCollider('hard');
  assert.equal(colliders('quiet')[0].mode, 'hard');
  api.objects.remove(ghost);

  assert.throws(() => new AvatarEntity({ collider: 'bouncy' }), /mode は 'soft'・'hard'・'none'/);
});

test('remote AvatarEntity is soft but not pushable (peer authority)', () => {
  const remote = new AvatarEntity({ participantId: 'peer-1', position: [0, 0, 0] });
  const shape = remote.bodyCollider(undefined);
  assert.equal(shape.mode, 'soft');
  assert.equal(shape.push, undefined);
});

test('EntityObject collider is designed per entity: soft, hard, none', () => {
  class Cushion extends EntityObject { static collider = { mode: 'soft', radius: 0.5, softness: 0.8 }; }
  class Door extends EntityObject { static collider = { mode: 'hard', size: [1, 0.2], height: 2, top: false }; }
  class Lamp extends EntityObject { static state = { on: false }; }
  assert.equal(new Cushion().colliderMode, 'soft');
  assert.equal(new Door().colliderMode, 'hard');
  assert.equal(new Lamp().colliderMode, 'none');

  const world = new EntityWorld();
  assert.equal(world.add('none', new Cushion(), { collider: 'none' }).colliderMode, 'none');
  assert.equal(world.add('hard', new Cushion(), { collider: { mode: 'hard' } }).colliderSpec.radius, 0.5);
  assert.throws(() => world.add('bad', new Cushion(), { collider: 'bouncy' }), /mode は/);
  assert.throws(() => world.add('bad', new Cushion(), { collider: () => {} }), /当たり判定を返していません/);
  assert.equal(world.object('bad'), undefined);
});

test('placed EntityObject registers its collider and unregisters on removal', () => {
  const { scene, hooks, registries, colliders } = setup();
  const entities = createEntityService({ hooks, registries, scene, player: () => null });
  class Cushion extends EntityObject { static collider = 'soft'; }
  class Rock extends EntityObject { static collider = { mode: 'hard', radius: 0.4, height: 0.8 }; }
  class Lamp extends EntityObject {}

  const offCushion = entities.place('cushion', new Cushion(), { position: { x: 1, y: 0, z: 0 } });
  const offRock = entities.place('rock', new Rock(), { position: { x: 3, y: 0, z: 0 } });
  entities.place('lamp', new Lamp(), { position: { x: 5, y: 0, z: 0 } });

  const list = colliders();
  assert.deepEqual(list.map((c) => c.mode).sort(), ['hard', 'soft']);
  const hard = list.find((c) => c.mode === 'hard');
  assert.equal(hard.topY, 0.8);
  // 硬い物は完全に塞ぐ
  const pos = { x: 3.5, z: 0 };
  resolveColliderXZ(pos, hard, 0.35);
  assert.ok(Math.abs(pos.x - 3.75) < 1e-6);

  offRock();
  // 置く側で切った物は、当たり判定に出ない
  entities.place('rock', new Rock(), { collider: 'none' });
  assert.deepEqual(colliders().map((c) => c.mode), ['soft']);

  offCushion();
  assert.equal(colliders().length, 0);
});

test('StaticObject collider stays hard', () => {
  const { api, colliders } = setup();
  const placed = api.objects.addBox({ position: [0, 0.5, 0] });
  assert.equal(colliders().length, 1);
  assert.notEqual(colliders()[0].mode, 'soft');
  placed.dispose();
  assert.throws(() => api.objects.addBox({ collider: { mode: 'soft' } }), /硬い（hard）が原則/);
});

test('sample rooms set avatarCollision per room', async () => {
  const { readFile } = await import('node:fs/promises');
  const expected = [
    ['../extrapack/src/plugins/night-hotel/index.js', 'none'],
    ['../extrapack/src/plugins/which-shoji/index.js', 'none'],
    ['../sample/plugins/sample-world/index.js', 'soft'],
    ['../sample/rooms/garden/install.js', 'soft'],
    ['../sample/rooms/ai-test-room/index.js', 'soft'],
    ['../sample/rooms/code-lab-room/index.js', 'hard']
  ];
  for (const [path, mode] of expected) {
    const source = await readFile(new URL(path, import.meta.url), 'utf8');
    assert.match(source, new RegExp(`avatarCollision: '${mode}'`), `${path} should be ${mode}`);
  }
});
