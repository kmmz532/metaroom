import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from 'metaroom/procedural-texture.js';
import { GARDEN, GARDEN_PATHS, pathContains, surfaceAt } from './layout.js';
import { inStairwell, isUnderground } from './stairwell-site.js';
import { blossomGeometry } from './plants.js';

// A wildflower: instance colours tint the blossom; the stem and leaf are dark enough to stay green.
function flowerGeometry() {
  const paint = (geometry, color) => {
    const c = new THREE.Color(color), count = geometry.attributes.position.count;
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [c.r, c.g, c.b]).flat(), 3));
    return geometry;
  };
  const stem = new THREE.CylinderGeometry(0.004, 0.006, 0.2, 4, 1, true).translate(0, 0.1, 0).toNonIndexed();
  const leaf = new THREE.ConeGeometry(0.014, 0.12, 3).translate(0, 0.06, 0).rotateZ(0.6).toNonIndexed();
  return mergeGeometries([paint(blossomGeometry(0.05).translate(0, 0.2, 0), 0xffffff), paint(stem, 0x4f7a35), paint(leaf, 0x4f7a35)]);
}

// Grass tufts and small wildflowers on the open lawn: two instanced draws, no colliders.
export function createLawnDetail(group, colliders, m, { tufts = 900, flowers = 370 } = {}) {
  const random = seededRandom(6173);
  const open = (x, z) => surfaceAt(x, z) === 'grass' && !isUnderground(inStairwell({ x: GARDEN.x + x, y: -1, z: GARDEN.z + z })) && !GARDEN_PATHS.some(p => pathContains(p, x, z, 0.25)) &&
    !colliders.some(b => (b.height ?? b.topY ?? Infinity) > 0 && GARDEN.x + x > b.minX - 0.2 && GARDEN.x + x < b.maxX + 0.2 && GARDEN.z + z > b.minZ - 0.2 && GARDEN.z + z < b.maxZ + 0.2);
  const blade = (angle, height) => new THREE.ConeGeometry(0.018, height, 3).translate(0, height / 2, 0).rotateX(0.35).rotateY(angle);
  const tuftMesh = new THREE.InstancedMesh(mergeGeometries([blade(0, 0.2), blade(1.4, 0.15), blade(2.9, 0.22), blade(4.4, 0.16)]), m.tuft, tufts);
  const flowerMesh = new THREE.InstancedMesh(flowerGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: true, side: THREE.DoubleSide }), flowers);
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const place = (mesh, i, x, z, scale) =>
    mesh.setMatrixAt(i, matrix.compose(new THREE.Vector3(x, 0, z), turn.setFromAxisAngle(up, random() * Math.PI * 2), new THREE.Vector3(scale, scale, scale)));
  let t = 0, f = 0;
  for (let tries = 0; tries < tufts * 8 && t < tufts; tries++) {
    const x = (random() - 0.5) * 46, z = (random() - 0.5) * 46;
    if (!open(x, z)) continue;
    place(tuftMesh, t++, x, z, 0.8 + random() * 0.8);
    // Flowers grow in loose drifts rather than evenly.
    if (f < flowers - 110 && Math.sin(x * 0.55) + Math.cos(z * 0.6 + x * 0.2) > 0.5) {
      flowerMesh.setColorAt(f, m.flowers[(Math.floor(x / 5) + (f % 2) + 20) % m.flowers.length].color);
      place(flowerMesh, f++, x, z, 0.8 + random() * 0.5);
    }
  }
  // A small meadow south of the play court.
  for (let tries = 0; tries < 400 && f < flowers; tries++) {
    const x = -18.5 + random() * 6, z = 14.4 + random() * 3.4;
    if (!open(x, z)) continue;
    flowerMesh.setColorAt(f, m.flowers[Math.floor(random() * m.flowers.length)].color);
    place(flowerMesh, f++, x, z, 1 + random() * 0.6);
  }
  tuftMesh.count = t;
  flowerMesh.count = f;
  for (const mesh of [tuftMesh, flowerMesh]) {
    mesh.name = 'garden-lawn-detail';
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
}
