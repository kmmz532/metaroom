import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { attach, createAttachment } from '../src/world/attachment.js';
import { createHooks } from '../src/plugins.js';

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('attachment pose follows a nested rotated Object3D parent', () => {
  const root = new THREE.Group();
  root.position.set(10, 0, -5);
  root.rotation.y = Math.PI / 2;
  const cart = new THREE.Group();
  cart.position.set(2, 0.5, 0);
  root.add(cart);
  const a = createAttachment({ parent: cart, local: { x: 1, y: 0.66, z: 0.24 }, localYaw: Math.PI / 2 });
  const pose = a.pose();
  // root の回転で local +x はワールド -z 方向へ向く
  assert.ok(near(pose.x, 10.24), `x=${pose.x}`);
  assert.ok(near(pose.z, -5 - 3), `z=${pose.z}`);
  assert.ok(near(pose.y, 1.16));
  assert.ok(near(pose.yaw, Math.PI));
  cart.position.x = 4;
  assert.ok(near(a.pose().z, -10));
});

test('attachment works with a plain pose parent and plain target (no Three.js)', () => {
  const parent = { position: { x: 0, y: 0, z: 0 }, yaw: 0 };
  const child = { x: 0, y: 0, z: 0, yaw: 0 };
  const handle = attach(child, { parent, local: [1, 2, 0], localYaw: 0.5 });
  assert.deepEqual([child.x, child.y, child.z, child.yaw], [1, 2, 0, 0.5]);
  parent.position.x = 5;
  parent.yaw = Math.PI / 2;
  handle.update();
  assert.ok(near(child.x, 5) && near(child.z, -1), `${child.x},${child.z}`);
  assert.ok(near(child.yaw, Math.PI / 2 + 0.5));
});

test('attach with hooks follows every frame until detach', () => {
  const hooks = createHooks();
  const parent = { x: 0, y: 0, z: 0, yaw: 0 };
  const seen = [];
  const handle = attach((pose) => seen.push(pose.x), {
    parent, local: { x: 0.5, y: 0, z: 0 }, hooks
  });
  parent.x = 2;
  hooks.emit('frame', 1 / 60);
  assert.equal(seen.at(-1), 2.5);
  assert.equal(handle.detach(), true);
  parent.x = 9;
  hooks.emit('frame', 1 / 60);
  assert.equal(seen.at(-1), 2.5);
  assert.equal(handle.detach(), false);
});

test('bind makes record fields live values from the parent pose', () => {
  const parent = () => ({ x: 3, y: 1, z: -2, yaw: 0.25 });
  const record = createAttachment({ parent, local: { x: 1, y: 0, z: 0 } })
    .bind({ name: 'lamp' }, {
      x: 'x', wz: 'z', topY: 'y',
      faceYaw: 'yaw', approachYaw: { from: 'yaw', offset: Math.PI },
      label: (pose) => `${pose.x.toFixed(2)}`
    });
  assert.ok(near(record.x, 3 + Math.cos(0.25)));
  assert.equal(record.topY, 1);
  assert.ok(near(record.approachYaw, 0.25 + Math.PI));
  assert.equal(record.label, record.x.toFixed(2));
});

test('applyTo moves an Object3D target and can keep its yaw', () => {
  const parent = new THREE.Group();
  parent.position.set(1, 0, 1);
  parent.rotation.y = Math.PI;
  const child = new THREE.Group();
  child.rotation.y = 0.3;
  const a = createAttachment({ parent, local: { x: 0, y: 1, z: 2 } });
  a.applyTo(child, { followYaw: false });
  assert.ok(near(child.position.x, 1) && near(child.position.z, -1));
  assert.equal(child.rotation.y, 0.3);
  a.applyTo(child);
  assert.ok(near(child.rotation.y, Math.PI));
});

test('invalid declarations fail with a reason instead of silently doing nothing', () => {
  assert.throws(() => createAttachment({}), /parent .* is required/);
  assert.throws(() => createAttachment({ parent: { x: 0, y: 0, z: 0 }, local: { x: 'a' } }), /local must be/);
  assert.throws(() => createAttachment({ parent: { x: 0, y: 0, z: 0 }, bogus: 1 }), /unknown option "bogus"/);
  assert.throws(() => createAttachment({ parent: { x: 0, y: 0, z: 0 } }).bind({}, { x: 'nope' }), /bind field "x"/);
  assert.throws(() => attach({}, { parent: { x: 0, y: 0, z: 0 }, hooks: {} }), /hooks must provide/);
});
