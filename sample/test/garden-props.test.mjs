import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GARDEN_PATHS, centerline } from '../rooms/garden/layout.js';
import { pavingGeometry, rackHeight } from '../rooms/garden/features.js';
import { createKit, bench, panelPosts, shrub } from '../rooms/garden/kit.js';
import { createFountainSound, fountainLevel } from '../rooms/garden/fountain-sound.js';

const mat = new THREE.MeshBasicMaterial();
const materials = { wood: mat, metal: mat, leaves: [mat, mat, mat] };
const kitAt = () => createKit(new THREE.Group(), { x: 0, z: 0 }, materials);

test('every path is paved with faces that look up, along its whole length', () => {
  const mesh = new THREE.Mesh(pavingGeometry(), new THREE.MeshBasicMaterial());
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  for (const path of GARDEN_PATHS.filter(p => p.kind === 'curve' || p.kind === 'ring')) {
    for (const [x, z] of centerline(path, 1)) {
      // Front faces only, as rendered: a wrongly wound strip is invisible from above.
      ray.set(new THREE.Vector3(x + 1e-4, 2, z + 1e-4), down);
      assert.ok(ray.intersectObject(mesh).length, `${path.id} is missing at ${x},${z}`);
    }
  }
});

test('decorative shrubs do not add collision bounds', () => {
  const kit = kitAt();
  shrub(kit, materials, 2, -3, 4);
  assert.ok(kit.group.children.length > 0);
  assert.deepEqual(kit.colliders, []);
});

test('bench back slats are carried by uprights that reach the seat frame', () => {
  for (const faceYaw of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) {
    const kit = kitAt();
    bench(kit, materials, 0, 0, { faceYaw });
    kit.group.updateMatrixWorld(true);
    const boxes = kit.group.children.map(part => new THREE.Box3().setFromObject(part));
    // Flood from the parts on the ground through touching parts: nothing may be left floating.
    const joined = new Set(boxes.filter(b => b.min.y < 0.01));
    for (let grew = true; grew;) {
      grew = false;
      for (const b of boxes) if (!joined.has(b) && [...joined].some(j => j.intersectsBox(b))) { joined.add(b); grew = true; }
    }
    assert.equal(joined.size, boxes.length);
    assert.ok(Math.max(...boxes.map(b => b.max.y)) > 0.95);
    const seat = kit.colliders[0], back = kit.colliders[1];
    const behind = [(back.minX + back.maxX) / 2, (back.minZ + back.maxZ) / 2];
    assert.ok(behind[0] * Math.sin(faceYaw) + behind[1] * Math.cos(faceYaw) < -0.2);
    assert.equal(seat.topY, 0.46);
  }
});

test('panel posts stand outside the panel', () => {
  for (const yaw of [0, Math.PI / 2]) {
    const kit = kitAt();
    panelPosts(kit, mat, 0, 0, { yaw, width: 4.2, height: 2 });
    for (const post of kit.colliders) {
      const along = yaw ? Math.abs(post.minZ + post.maxZ) / 2 : Math.abs(post.minX + post.maxX) / 2;
      assert.ok(along + 1e-9 >= 4.2 / 2 + 0.05);
    }
  }
});

test('a ball rests in contact with both rack rails', () => {
  for (const r of [0.16, 0.23]) {
    const centre = rackHeight(r) + r;
    assert.ok(Math.abs(Math.hypot(centre - 0.6, 0.1) - (r + 0.02)) < 1e-9);
  }
});

test('the fountain is heard near the basin and stops with distance or outside the garden', () => {
  assert.equal(fountainLevel(0), 0.5);
  assert.equal(fountainLevel(20), 0);
  assert.ok(fountainLevel(5) > fountainLevel(10));
  const calls = [];
  const audio = {
    addEffect() {},
    playLoop: (name, level) => (calls.push(['play', level.gain]), { set: l => calls.push(['set', l.pan]), stop: () => calls.push(['stop']) })
  };
  const camera = new THREE.PerspectiveCamera();
  let active = true;
  const update = createFountainSound({ source: { x: 0, z: 0 }, url: 'x', audio: () => audio, camera, active: () => active });
  camera.position.set(0, 1, 6);
  camera.updateMatrixWorld();
  update();
  assert.equal(calls[0][0], 'play');
  camera.position.set(-6, 1, 0);
  camera.updateMatrixWorld();
  update();
  assert.ok(calls[1][1] > 0.5); // to the right
  active = false;
  update();
  update();
  assert.deepEqual(calls.slice(2), [['stop']]);
});
