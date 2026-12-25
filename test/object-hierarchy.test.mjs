// 階層は確定: WorldObject > StaticObject / EntityObject > AvatarEntity。
// 例外の土台を作らないことを、instanceof で固定する。
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BoxObject, CreatorObject, LightObject, createCreatorApi } from '../src/creator-api.js';
import { createHooks, createRegistries } from '../src/plugins.js';
import { AvatarEntity } from '../src/player/avatar-entity.js';
import { EntityObject } from '../src/world/entity/entity-object.js';
import { StaticObject, WorldObject } from '../src/world/world-object.js';

function setup() {
  const scene = new THREE.Scene();
  const hooks = createHooks();
  const registries = createRegistries(hooks);
  const api = createCreatorApi({ scene, hooks, registries });
  return { scene, hooks, registries, api };
}

test('hierarchy: StaticObject and EntityObject branch from WorldObject, AvatarEntity under EntityObject', () => {
  const box = new BoxObject();
  assert.ok(box instanceof StaticObject);
  assert.ok(box instanceof WorldObject);
  assert.ok(!(box instanceof EntityObject));
  // 互換名は同じクラス
  assert.equal(CreatorObject, StaticObject);
  assert.ok(box instanceof CreatorObject);

  class Lamp extends EntityObject { static state = { on: false }; }
  const lamp = new Lamp();
  assert.ok(lamp instanceof EntityObject);
  assert.ok(lamp instanceof WorldObject);
  assert.ok(!(lamp instanceof StaticObject));
  assert.equal(lamp.typeId, 'Lamp');
  assert.equal(lamp.id, null);

  const npc = new AvatarEntity({ name: '案内人' });
  assert.ok(npc instanceof AvatarEntity);
  assert.ok(npc instanceof EntityObject);
  assert.ok(npc instanceof WorldObject);
  assert.ok(!(npc instanceof StaticObject));

  // 部屋定義で置く物も StaticObject
  const placed = new StaticObject('chair-1', 'chair');
  assert.equal(placed.id, 'chair-1');
  assert.equal(placed.typeId, 'chair');
  placed.activate();
  assert.equal(placed.added, true);
  assert.equal(placed.dispose(), true);
  assert.equal(placed.disposed, true);

  // 継承した自作部品も同じ階層に入る
  class MyBench extends BoxObject {
    constructor() { super({ size: [1.8, 0.45, 0.6], seat: true }); }
  }
  const bench = new MyBench();
  assert.ok(bench instanceof StaticObject && bench instanceof WorldObject);
});

test('NPC: AvatarEntity stands in the room via objects.add, talks, removes and re-adds', () => {
  const { scene, api, registries } = setup();
  let talked = null;
  const npc = new AvatarEntity({
    name: '案内人',
    position: [2, 0, -3],
    yaw: Math.PI,
    interact: { verb: '話す', run: (target) => { talked = target; } }
  });
  assert.equal(npc.added, false);
  assert.equal(scene.children.includes(npc.actor), false);
  assert.deepEqual(npc.position.toArray(), [2, 0, -3]);
  assert.equal(npc.yaw, Math.PI);

  api.objects.add(npc);
  assert.equal(npc.added, true);
  assert.equal(npc.active, true);
  assert.equal(scene.children.includes(npc.actor), true);
  assert.equal([...registries.of('interactable').values()].length, 1);

  npc.say('ようこそ');
  assert.equal(npc.said, 'ようこそ');

  // 制御入力で動く（AI制御の最小形）
  npc.setControl(() => ({ forward: 1, right: 0 }));
  const before = npc.position.clone();
  npc.update(0.5);
  assert.notDeepEqual(npc.position.toArray(), before.toArray());

  assert.equal(api.objects.remove(npc), true);
  assert.equal(npc.added, false);
  assert.equal(scene.children.includes(npc.actor), false);
  assert.equal([...registries.of('interactable').values()].length, 0);
  api.objects.add(npc);
  assert.equal(npc.added, true);

  assert.equal(npc.dispose(), true);
  assert.equal(npc.disposed, true);
  assert.throws(() => api.objects.add(npc), /dispose\(\) 済み/);
  assert.throws(() => new AvatarEntity({ colour: 'red' }), /知らないオプション colour/);
  assert.equal(talked, null);
});

test('objects.add rejects a plain EntityObject with a reason (shared things go to entities)', () => {
  const { api } = setup();
  class Lamp extends EntityObject { static state = { on: false }; }
  assert.throws(() => api.objects.add(new Lamp()), /entities に置いてください/);
  const lamp = new LightObject();
  assert.ok(lamp instanceof StaticObject);
  api.objects.add(lamp);
  assert.equal(lamp.added, true);
  lamp.dispose();
});

test('remote body: AvatarEntity carries participantId and network control input', () => {
  const remote = new AvatarEntity({ name: '相手', participantId: 'peer-1', position: [1, 0, 2], yaw: 0.5 });
  assert.equal(remote.participantId, 'peer-1');
  remote._markAdded();
  remote.receive({ p: [3, 0, 4, 1], pose: [0, 0, 0, 0, 0, 0, 0, 0], action: { id: null } });
  assert.equal(remote.received().position.x, 3);
  remote.follow(0.1, true);
  assert.ok(Array.isArray(remote.pose()));
  assert.equal(typeof remote.actionAge(), 'number');
  remote.dispose();
  assert.equal(remote.disposed, true);

  // NPC（参加者のいない身体）は participantId が null
  const npc = new AvatarEntity({ name: '案内人' });
  assert.equal(npc.participantId, null);
  npc.dispose();
  assert.throws(() => new AvatarEntity({ participantId: 42 }), /participantId は文字列/);
});
