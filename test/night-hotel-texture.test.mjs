import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDoor, orientTextTexture } from '../sample/plugins/night-hotel/hotel.js';

test('door text counteracts a mirrored room without changing the hinge', () => {
  const old = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {}, strokeRect() {}, fillText() {} }) }) };
  const material = new THREE.MeshBasicMaterial();
  const palette = { trim: material, gold: material, wood: material };
  try {
    for (const mirror of [1, -1]) {
      const room = new THREE.Group();
      room.scale.x = mirror;
      const door = createDoor(room, palette, { label: '002', mirror });
      const plaque = door.pivot.children.find(mesh => mesh.material?.map);
      const map = plaque.material.map;
      assert.equal(map.repeat.x, mirror);
      assert.equal(map.offset.x, mirror === -1 ? 1 : 0);
      assert.equal(door.pivot.position.x, -.59);
      door.pivot.rotation.y = Math.PI / 2;
      assert.equal(map.repeat.x, mirror);
    }
    const map = orientTextTexture(new THREE.Texture(), -1);
    orientTextTexture(map, 1);
    assert.equal(map.repeat.x, 1);
    assert.equal(map.offset.x, 0);
  } finally {
    if (old === undefined) delete globalThis.document; else globalThis.document = old;
  }
});
