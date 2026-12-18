import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from 'metaroom/procedural-texture.js';
import { GARDEN, GARDEN_PATHS, pathContains } from './layout.js';

// Grass tufts and small wildflowers on the open lawn: two instanced draws, no colliders.
export function createLawnDetail(group, colliders, m, { tufts = 900, flowers = 260 } = {}) {
  const random = seededRandom(6173);
  const open = (x, z) => !GARDEN_PATHS.some(p => pathContains(p, x, z, 0.25)) &&
    !colliders.some(b => GARDEN.x + x > b.minX - 0.2 && GARDEN.x + x < b.maxX + 0.2 && GARDEN.z + z > b.minZ - 0.2 && GARDEN.z + z < b.maxZ + 0.2);
  const blade = (angle, height) => new THREE.ConeGeometry(0.018, height, 3).translate(0, height / 2, 0).rotateX(0.35).rotateY(angle);
  const tuftMesh = new THREE.InstancedMesh(mergeGeometries([blade(0, 0.2), blade(1.4, 0.15), blade(2.9, 0.22), blade(4.4, 0.16)]), m.tuft, tufts);
  const flowerMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.045, 0).translate(0, 0.2, 0), new THREE.MeshStandardMaterial({ roughness: 0.85 }), flowers);
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const place = (mesh, i, x, z, scale) =>
    mesh.setMatrixAt(i, matrix.compose(new THREE.Vector3(x, 0, z), turn.setFromAxisAngle(up, random() * Math.PI * 2), new THREE.Vector3(scale, scale, scale)));
  let t = 0, f = 0;
  for (let tries = 0; tries < tufts * 8 && t < tufts; tries++) {
    const x = (random() - 0.5) * 46, z = (random() - 0.5) * 46;
    if (!open(x, z)) continue;
    place(tuftMesh, t++, x, z, 0.8 + random() * 0.8);
    // Flowers grow in loose drifts rather than evenly.
    if (f < flowers && Math.sin(x * 0.55) + Math.cos(z * 0.6 + x * 0.2) > 0.5) {
      flowerMesh.setColorAt(f, m.flowers[(Math.floor(x / 5) + (f % 2) + 20) % m.flowers.length].color);
      place(flowerMesh, f++, x, z, 0.8 + random() * 0.5);
    }
  }
  tuftMesh.count = t;
  flowerMesh.count = f;
  for (const mesh of [tuftMesh, flowerMesh]) {
    mesh.name = 'garden-lawn-detail';
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
}
