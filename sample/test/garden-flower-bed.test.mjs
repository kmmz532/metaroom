import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createKit, flowerBed } from '../rooms/garden/kit.js';
import { plaza, flowerGarden } from '../rooms/garden/features.js';
import { createGardenMaterials } from '../rooms/garden/materials.js';
import { createHotelExterior } from '../rooms/garden/hotel.js';
import { HOTEL_SITE } from '../rooms/garden/hotel-site.js';
import { surface } from '../../extrapack/src/rooms/shared/surfaces.js';
import { createGarden } from '../rooms/garden/index.js';
import { GARDEN, GARDEN_BOUNDS, GARDEN_ENTRY, DESTINATIONS, unreachableDestinations } from '../rooms/garden/layout.js';
import { createMovement } from '../../src/player/movement.js';

const isPlanter = box => Math.abs(box.topY - 0.375) < 1e-9;

function canvasStub(t) {
  const document = globalThis.document;
  const idle = globalThis.requestIdleCallback;
  const noop = () => {};
  const context = new Proxy({
    measureText: text => ({ width: text.length * 12 }),
    getImageData: (_x, _y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
    createRadialGradient: () => ({ addColorStop: noop })
  }, { get: (target, key) => target[key] ?? noop });
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  // Construction tests only; no deferred pixel-painting or GPU work.
  globalThis.requestIdleCallback = noop;
  t.after(() => {
    if (document === undefined) delete globalThis.document; else globalThis.document = document;
    if (idle === undefined) delete globalThis.requestIdleCallback; else globalThis.requestIdleCallback = idle;
  });
}

test('hotel and garden use the same planter and flowers, with local palettes and exact footprints', t => {
  canvasStub(t);
  const materials = createGardenMaterials({ loadTextures: false });
  const group = new THREE.Group();
  group.position.set(GARDEN.x, 0, GARDEN.z);
  const kit = createKit(group, GARDEN, materials);
  createHotelExterior(kit, materials);
  plaza(kit, materials);
  flowerGarden(kit, materials);
  group.updateMatrixWorld(true);
  const planters = kit.colliders.filter(isPlanter);
  assert.equal(planters.length, 8);

  for (const box of planters) {
    const x = (box.minX + box.maxX) / 2 - GARDEN.x;
    const z = (box.minZ + box.maxZ) / 2 - GARDEN.z;
    const hotel = Math.abs(z - (HOTEL_SITE.z + 3.5)) < 1e-7;
    const base = group.children.find(obj => obj.geometry.type === 'BoxGeometry' &&
      Math.abs(obj.position.x - x) < 1e-7 && Math.abs(obj.position.z - z) < 1e-7 &&
      Math.abs(obj.position.y - 0.17) < 1e-7);
    assert.ok(base);
    assert.equal(base.material.color.getHex(), hotel ? 0xd5c3a6 : 0x8d8a7e);
    assert.equal(base.material.map, materials.planterEdge.map);
    assert.equal(base.material.normalMap, materials.planterEdge.normalMap);
    const bounds = new THREE.Box3().setFromObject(base);
    for (const [actual, expected] of [[bounds.min.x, box.minX], [bounds.max.x, box.maxX], [bounds.min.z, box.minZ], [bounds.max.z, box.maxZ]]) {
      assert.ok(Math.abs(actual - expected) < 1e-6);
    }
    const soil = group.children.find(obj => obj.geometry.type === 'BoxGeometry' &&
      Math.abs(obj.position.x - x) < 1e-7 && Math.abs(obj.position.z - z) < 1e-7 &&
      Math.abs(obj.position.y - 0.35) < 1e-7);
    assert.ok(soil);
    const expected = surface(new THREE.MeshStandardMaterial({ color: hotel ? 0x453b34 : 0x514333 }), 'soil');
    assert.equal(soil.material.color.getHex(), expected.color.getHex());
    assert.equal(soil.material.map, expected.map);
    assert.ok(Math.abs(new THREE.Box3().setFromObject(soil).max.y - box.topY) < 1e-6);
    const flowers = group.children.filter(obj => obj.geometry.name === 'garden-flower-clump' &&
      obj.position.y > box.topY + 0.3 && obj.position.y < box.topY + 0.4 &&
      Math.abs(obj.position.x - x) < (box.maxX - box.minX) / 2 &&
      Math.abs(obj.position.z - z) < (box.maxZ - box.minZ) / 2);
    assert.equal(flowers.length, hotel ? 7 : Math.abs(z + 15.8) < 1e-7 ? 10 : 8);
    for (const flower of flowers) {
      assert.ok(materials.flowers.includes(flower.material));
    }
  }
});

test('a one-flower bed stays centered and negative offsets still select the palette', () => {
  const mat = new THREE.MeshBasicMaterial();
  const materials = { planterEdge: mat, soil: mat, leaves: [mat], flowers: [mat, mat.clone(), mat.clone()] };
  const group = new THREE.Group();
  flowerBed(createKit(group, { x: 0, z: 0 }, materials), materials, 7, -4, { columns: 1, rows: 1, offset: -1 });
  const flower = group.children.at(-1);
  assert.equal(flower.position.x, 7);
  assert.equal(flower.position.z, -4);
  assert.equal(flower.material, materials.flowers[2]);
});

test('garden planters block walking, allow jumping onto the soil, and preserve walking routes', t => {
  canvasStub(t);
  const garden = createGarden(new THREE.Group(), { loadTextures: false });
  for (const _ of garden.build());
  assert.equal(garden.supports.filter(isPlanter).length, 8);
  assert.ok(garden.supports.every(box => garden.colliders.includes(box)));
  assert.deepEqual(unreachableDestinations(garden.colliders, GARDEN_BOUNDS, GARDEN_ENTRY, DESTINATIONS), []);
  const bed = garden.supports.filter(isPlanter).find(b => Math.abs((b.minX + b.maxX) / 2 - 6.5) < 1e-7);
  const player = new THREE.Group();
  const movement = createMovement({
    player, radius: 0.25,
    world: { ceiling: 4, clampToRoom: () => true, colliders: () => garden.colliders, supports: () => garden.supports },
    avatarHeight: () => 1.6,
    view: { firstPerson: () => false, secondPerson: () => false, yaw: () => 0 },
    input: { sprintHeld: () => false, setSprintHeld() {}, sneakHeld: () => false, showCrouch() {}, showProne() {} },
    sitting: { state: { active: false, phase: 'none' }, standUp() {} },
    canChangePosture: () => true, canLieDown: () => true,
    advanceGait() {}, playFootstep() {}, showToast() {}, t: key => key,
    hooks: { applyFilters: (_key, value) => value }, controllers: { values: () => [] }
  });
  // The 0.8 m gap between the north-west beds remains passable for a 0.5 m-wide player.
  const gap = new THREE.Vector3(GARDEN.x - 15, 0, GARDEN.z - 15.8);
  const originalGap = gap.clone();
  movement.resolveCollisions(gap);
  assert.deepEqual(gap.toArray(), originalGap.toArray());

  const x = (bed.minX + bed.maxX) / 2;
  player.position.set(x, 0, bed.minZ - 0.25);
  const step = (forward = 0) => {
    movement.updateCrouchJump(1 / 120);
    movement.updatePlayerMovement(1 / 120, { forward, right: 0 });
  };
  for (let i = 0; i < 120; i++) step(1);
  assert.ok(Math.abs(player.position.z - (bed.minZ - 0.25)) < 1e-7);
  movement.startJump();
  for (let i = 0; i < 52; i++) step(1);
  for (let i = 0; i < 120; i++) step();
  assert.equal(movement.jump.active, false);
  assert.equal(player.position.y, bed.topY);
  assert.ok(player.position.z >= bed.minZ && player.position.z <= bed.maxZ);
  for (let i = 0; i < 145; i++) step(1);
  assert.ok(player.position.z > bed.maxZ + 0.25);
  assert.equal(player.position.y, 0);
});

test('visitors climb the fountain step, hop over its rim, wade to the baluster and leave again', t => {
  canvasStub(t);
  const garden = createGarden(new THREE.Group(), { loadTextures: false });
  for (const _ of garden.build()) { /* run the staged build */ }
  const near = garden.colliders.filter(box => Math.abs((box.minX + box.maxX) / 2 - GARDEN.x) < 1e-6 && Math.abs((box.minZ + box.maxZ) / 2 - GARDEN.z) < 1e-6);
  const player = new THREE.Group();
  const movement = createMovement({
    player, radius: 0.25,
    world: { ceiling: 20, clampToRoom: () => true, colliders: () => near, supports: () => near.filter(box => box.topY !== undefined) },
    avatarHeight: () => 1.6,
    view: { firstPerson: () => false, secondPerson: () => false, yaw: () => 0 },
    input: { sprintHeld: () => false, setSprintHeld() {}, sneakHeld: () => false, showCrouch() {}, showProne() {} },
    sitting: { state: { active: false, phase: 'none' }, standUp() {} },
    canChangePosture: () => true, canLieDown: () => true, advanceGait() {}, playFootstep() {}, showToast() {}, t: key => key,
    hooks: { applyFilters: (_key, value) => value }, controllers: { values: () => [] }
  });
  const walk = (frames, forward) => {
    for (let i = 0; i < frames; i++) {
      movement.updateCrouchJump(1 / 120);
      movement.updatePlayerMovement(1 / 120, { forward, right: 0 });
    }
  };
  const distance = () => GARDEN.z - player.position.z;
  player.position.set(GARDEN.x, 0, GARDEN.z - 3);
  walk(240, 1);
  assert.ok(Math.abs(distance() - 1.99) < 1e-3, 'stops at the rim');
  assert.equal(player.position.y, 0.09);
  movement.startJump();
  walk(60, 1);
  walk(120, 0);
  assert.ok(distance() < 1.23);
  assert.equal(player.position.y, 0.3);
  walk(120, -1);
  assert.ok(Math.abs(distance() - 1.23) < 1e-3, 'the rim holds visitors in');
  movement.startJump();
  walk(240, -1);
  assert.ok(distance() > 2.2);
  assert.equal(player.position.y, 0);
});
