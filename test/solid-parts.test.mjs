import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { InteractionReach } from '../src/interaction/interaction-reach.js';
import { createHooks, createRegistries } from '../src/plugins.js';
import { Carrier, Holdable } from '../src/plugins/objects/holdable.js';
import { EntityObject } from '../src/world/entity/entity-object.js';
import { createEntityService } from '../src/world/entity/entity-service.js';
import { EntityWorld } from '../src/world/entity/entity-world.js';
import { ObjectView } from '../src/world/entity/object-view.js';

const box = (w, h, d) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial());

function setup() {
  const hooks = createHooks(), registries = createRegistries(hooks), scene = new THREE.Scene(), group = new THREE.Group();
  const service = createEntityService({ hooks, registries, scene, player: () => ({ group }) });
  return { hooks, scene, service, colliders: () => hooks.applyFilters('player:colliders', []) };
}

class Desk extends EntityObject {
  static state = { n: 0 };
  static actions = { turn: { label: '回す', accepts: (n) => n > 0 } };
  turn(_player, n) { this.state.n = n; }
}

test('solid の台は体を止め、その物の操作だけを遮らない', () => {
  const { service, colliders } = setup();
  const desk = new Desk(), view = new ObjectView(desk), top = box(2, 1, 1);
  top.position.y = 0.5;
  view.add(view.solid(top));
  const remove = service.place('desk', desk, { position: [0, 0, -3], yaw: Math.PI / 2, view });
  const [solid] = colliders().filter(({ topY }) => topY === 1);
  assert.deepEqual([solid.minX, solid.maxX, solid.minZ, solid.maxZ].map((v) => +v.toFixed(3)), [-0.5, 0.5, -4, -2], '物の位置と向きに従う');

  const reach = new InteractionReach({ position: () => ({ x: 0, y: 0, z: -1.5 }), colliders });
  const other = new Desk();
  service.place('other', other);
  const target = { x: 0, y: 0.5, z: -3.8 };
  assert.equal(reach.obstacle({ target, worldObject: desk }), null);
  assert.equal(reach.obstacle({ target, worldObject: other, interactionBounds: { minX: 0, maxX: 0, minZ: -3.8, maxZ: -3.8 } })?.reason, 'occluded', 'ほかの物の操作は遮る');

  top.visible = false;
  assert.equal(colliders().includes(solid), false, '隠した部品は通り抜けられる');
  top.visible = true;
  remove();
  assert.deepEqual([colliders().length, desk.colliders.length], [0, 0]);
});

test('見た目に加えていない部品を solid にすると、置くときに知らせ、何も残さない', () => {
  const { service, colliders } = setup();
  const desk = new Desk(), view = new ObjectView(desk);
  view.solid(box(1, 1, 1));
  assert.throws(() => service.place('desk', desk, { view }), /見た目の中にありません/);
  assert.deepEqual([colliders().length, service.get('desk')], [0, undefined]);
});

test('値の渡し方の誤りを、置くときに知らせる', () => {
  class NoAccepts extends EntityObject {
    static actions = { turn: { label: '回す' } };
    turn(_player, _n) {}
  }
  assert.throws(() => new EntityWorld().add('a', new NoAccepts()), /turn は値を受け取りますが、accepts がありません/);

  const place = (value) => {
    const { service } = setup(), desk = new Desk(), view = new ObjectView(desk), part = box(1, 1, 1);
    view.add(view.button(part, 'turn', value, { label: '取っ手' }));
    return () => service.place('desk', desk, { view });
  };
  assert.throws(place(undefined), /取っ手.*null.*受け付けません/);
  assert.throws(place(-1), /-1.*受け付けません/);
  assert.doesNotThrow(place(2));
  assert.doesNotThrow(place(() => -1), '関数の値は、押すときに調べる');
});

test('Carrier の範囲に置いた物は一緒に動き、持ち上げると外れる', () => {
  class Cart extends EntityObject {
    components = { cargo: new Carrier({ size: [2, 1, 1], at: [0, 0.5, 0] }) };
    static actions = { push: { label: '押す', reach: Infinity }, drop: { label: '降ろす', reach: Infinity } };
    push() { this.position = { x: this.position.x + 5, y: 0, z: 0 }; this.yaw = Math.PI / 2; }
    drop() { this.components.cargo.unload(); }
  }
  class Key extends EntityObject { components = { hold: new Holdable({ surface: () => 0.5 }) }; }
  const world = new EntityWorld({ onError: (error) => { throw error; } }), cart = new Cart(), key = new Key(), far = new Key();
  world.add('cart', cart, { position: { x: 0, y: 0, z: 0 } });
  world.add('key', key, { position: { x: 0.8, y: 0.5, z: 0 } });
  world.add('far', far, { position: { x: 1.4, y: 0.5, z: 0 } });
  const at = (x) => ({ position: { x, y: 0, z: 0 }, yaw: 0, points: { rightHand: { x, y: 0.5, z: 0 } }, room: null });
  const act = (id, name, x) => { world.join('me', at(x)); assert.deepEqual(world.perform('me', { id, name }), { ok: true }); };
  act('key', 'pickUp', 0.8); act('key', 'putDown', 0.8);
  act('far', 'pickUp', 1.4); act('far', 'putDown', 1.4);
  assert.deepEqual([key.parent, far.parent], [cart, null]);
  act('cart', 'push', 0.8);
  assert.deepEqual([key.position.x, key.position.z].map((v) => +v.toFixed(3)), [5, -0.8], '向きの変化にも従う');
  act('key', 'pickUp', 5);
  assert.equal(key.parent, null);
  act('key', 'putDown', 5);
  assert.equal(key.parent, cart);
  // 範囲の外に立っていても、置く操作で範囲の中へ載る
  act('key', 'pickUp', 5);
  assert.ok(world.offers('me', 'cart', 'place'));
  world.join('me', { ...at(6.2), points: { rightHand: { x: 6.2, y: 1, z: 0 } } });
  assert.deepEqual(world.perform('me', { id: 'cart', name: 'place' }), { ok: true });
  assert.deepEqual([key.parent, key.position.y, cart.components.cargo.contains(key.position)], [cart, 0.5, true]);
  assert.equal(world.offers('me', 'cart', 'place'), false, '持っていない間は出さない');
  act('key', 'pickUp', 5);
  act('key', 'putDown', 5);
  act('cart', 'drop', 5);
  assert.deepEqual([key.parent, +key.position.x.toFixed(3)], [null, 5]);
});
