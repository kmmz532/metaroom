import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { colliderFromObject } from '../src/world/collider.js';
import { ensureTouchControls } from '../src/input/touch-controls.js';
import { withColliderSupports } from '../src/player/spatial.js';
import { createHologram } from '../src/plugins/hologram/index.js';

test('colliderFromObject makes a player:colliders box from a mesh', () => {
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 3));
  box.position.set(1, 1, -3);
  const collider = colliderFromObject(box);
  assert.deepEqual(collider, { minX: 0.5, maxX: 1.5, minZ: -4.5, maxZ: -1.5, minY: 0, topY: 2 });
  assert.equal(colliderFromObject(box, { top: false }).topY, undefined);
  assert.equal(colliderFromObject(box, { margin: 0.5 }).minX, 0);
  assert.throws(() => colliderFromObject(null), /Object3D/);
  assert.throws(() => colliderFromObject(new THREE.Group()), /no measurable/);
});

test('hologram position accepts { x, y, z } as well as [x, y, z]', () => {
  const previous = globalThis.document;
  const ctx = new Proxy({}, {
    get: (target, key) => key === 'measureText'
      ? (text) => ({ width: String(text).length * 10 })
      : target[key] ?? (() => {}),
    set: (target, key, value) => { target[key] = value; return true; }
  });
  const node = () => ({
    width: 0, height: 0, style: {}, children: [], getContext: () => ctx,
    append(child) { this.children.push(child); }, setAttribute() {}, remove() {}
  });
  globalThis.document = { createElement: node, body: node() };
  try {
    const group = new THREE.Group();
    const hologram = createHologram({ group, position: { x: 1, y: 1.6, z: -3 } });
    assert.equal(group.children.length > 0, true);
    hologram.dispose();
    assert.throws(() => createHologram({ group, position: { x: 1 } }), /\{ x, y, z \}/);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('ensureTouchControls creates only the missing elements', () => {
  const elements = new Map();
  const make = () => ({
    children: [],
    setAttribute() {},
    append(child) { this.children.push(child); if (child.id) elements.set(child.id, child); },
    remove() { elements.delete(this.id); }
  });
  const doc = {
    body: { append: (el) => elements.set(el.id, el) },
    createElement: make,
    getElementById: (id) => elements.get(id) ?? null
  };
  const { base, knob } = ensureTouchControls((key) => key, doc);
  assert.ok(base && knob);
  for (const id of ['joystick-base', 'touch-actions', 'btn-touch-sit', 'btn-touch-jump'])
    assert.ok(elements.has(id), id);
  const again = ensureTouchControls((key) => key, doc);
  assert.equal(again.created.length, 0);
});

test('VERSION matches package.json for cache checks', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  const version = readFileSync(new URL('../src/version.js', import.meta.url), 'utf8');
  assert.match(version, new RegExp(`export const VERSION = '${pkg.version.replaceAll('.', '\\.')}'`));
  assert.match(entry, /COMMIT, VERSION, VERSION_INFO, VERSION_LABEL/);
  assert.match(version, /VERSION_LABEL = `v\$\{VERSION\} \(\$\{COMMIT\.slice\(0, 8\)\}\)`/);
  assert.match(entry, /colliderFromObject/);
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /config: VERSION_INFO/);
});

test('colliderFromObject follow tracks a moving and turning mesh', () => {
  const door = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.2));
  door.position.set(0, 1, 0);
  const collider = colliderFromObject(door, { follow: true });
  assert.equal(collider.minX, -1);
  assert.equal(collider.topY, 2);
  door.position.set(5, 1.5, -2);
  assert.equal(collider.minX, 4);
  assert.ok(Math.abs(collider.maxZ - -1.9) < 1e-6);
  assert.equal(collider.topY, 2.5);
  door.rotation.y = Math.PI / 2;
  assert.ok(Math.abs(collider.minX - 4.9) < 1e-6);
  assert.ok(Math.abs(collider.maxZ - -1) < 1e-6);
  assert.equal(colliderFromObject(door, { follow: true, top: false }).topY, undefined);
});

test('topY colliders double as supports, without duplicates', () => {
  const pedestal = { minX: -3.4, maxX: -1.0, minZ: -4.2, maxZ: -1.8, topY: 0.4 };
  const wall = { minX: 0, maxX: 1, minZ: 0, maxZ: 1 };
  assert.deepEqual(withColliderSupports([], [pedestal, wall]), [pedestal]);
  assert.deepEqual(withColliderSupports([pedestal], [pedestal]), [pedestal]);
});

test('createPlayer defaults touchControls and autoUpdate on', () => {
  const player = readFileSync(new URL('../src/player/player.js', import.meta.url), 'utf8');
  assert.match(player, /touchControls = true,/);
  assert.match(player, /autoUpdate = true,/);
  // sample は自分で update を渡さない（autoUpdate と二重更新になる）
  const main = readFileSync(new URL('../sample/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /app\.start\(\(dt\) => me\.update\(dt\)\)/);
});
