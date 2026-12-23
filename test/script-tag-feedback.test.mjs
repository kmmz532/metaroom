import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { colliderFromObject } from '../src/world/collider.js';
import { ensureTouchControls } from '../src/input/touch-controls.js';
import { createHologram } from '../src/plugins/hologram/index.js';

test('colliderFromObject makes a player:colliders box from a mesh', () => {
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 3));
  box.position.set(1, 1, -3);
  const collider = colliderFromObject(box);
  assert.deepEqual(collider, { minX: 0.5, maxX: 1.5, minZ: -4.5, maxZ: -1.5, topY: 2 });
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
  assert.match(entry, new RegExp(`export const VERSION = '${pkg.version.replaceAll('.', '\\.')}'`));
  assert.match(entry, /colliderFromObject/);
});
