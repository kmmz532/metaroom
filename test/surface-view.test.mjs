import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';

const element = () => ({
  style: {}, children: [], listeners: {}, offsetHeight: 44,
  setAttribute() {}, focus() {}, remove() {},
  append(...items) { this.children.push(...items); },
  replaceChildren(...items) { this.children = items; },
  addEventListener(type, fn) { this.listeners[type] = fn; },
  querySelectorAll: () => []
});

test('a surface view eases to the surface, shows its content there, and returns the camera', async () => {
  const classes = new Set();
  const body = Object.assign(element(), { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } });
  Object.assign(globalThis, { document: { body, documentElement: { dataset: {} }, createElement: element, querySelector: () => null }, innerWidth: 1280, innerHeight: 720 });
  const { createSurfaceView } = await import('../src/ui/surface-view.js');
  const filters = {};
  let cameraMoves = true;
  const hooks = { check: () => cameraMoves, filter: (name, fn) => { filters[name] = fn; }, guard: (name, fn) => { filters[name] = fn; }, on: (name, fn) => { filters[name] = fn; } };
  const opened = new Set();
  const modal = { open: (id) => opened.add(id), close: (id) => opened.delete(id), isOpen: () => opened.size > 0 };
  const camera = new THREE.PerspectiveCamera(60, 1280 / 720, 0.02, 30);
  camera.position.set(2, 1.6, 4);
  let time = 0;
  const view = createSurfaceView({ camera, modal, hooks, id: 'sign', label: '', closeLabel: '', now: () => time });
  const [frame] = body.children;
  const frameAt = (t, other = false) => { time = t; const held = filters['view:override'](other); filters['player:render'](); return held; };

  assert.equal(frameAt(0), false);
  assert.equal(view.open({ object: new THREE.Object3D(), center: [0, 1.5, 0], size: [1, 0.6] }, element()), true);
  assert.equal(frameAt(0), true);
  assert.deepEqual(camera.position.toArray(), [2, 1.6, 4]);
  frameAt(0.3);
  assert.equal(frame.style.opacity, '0');
  assert.ok(camera.position.x > 0 && camera.position.x < 2);
  frameAt(1, true); // another plugin has already placed the camera
  assert.equal(frame.style.opacity, '1');
  assert.ok(Math.abs(camera.position.x) < 1e-9 && Math.abs(camera.position.y - 1.5) < 1e-9);
  const width = Number.parseFloat(frame.style.width);
  assert.ok(Math.abs(width / Number.parseFloat(frame.style.height) - 1 / 0.6) < 1e-3 && width <= 1280);

  view.close();
  assert.equal(opened.has('sign'), true);
  frameAt(1.2);
  assert.equal(frame.style.opacity, '0');
  frameAt(2);
  assert.ok(camera.position.distanceTo(new THREE.Vector3(2, 1.6, 4)) < 1e-9);
  assert.equal(view.active() || opened.has('sign') || classes.size > 0, false);

  // while the camera cannot be placed (VR), the content is centered on the page instead
  cameraMoves = false;
  const before = camera.position.toArray();
  view.open({ object: new THREE.Object3D(), center: [0, 1.5, 0], size: [1, 0.6] }, element());
  filters['player:render']();
  filters['player:render']();
  const [left, shown] = ['left', 'width'].map((side) => Number.parseFloat(frame.style[side]));
  assert.equal(frame.style.opacity, '1');
  assert.ok(Math.abs(left * 2 + shown - 1280) < 1e-6 && shown > 600);
  view.close();
  assert.equal(view.active() || opened.has('sign'), false);
  assert.deepEqual(camera.position.toArray(), before);
});
