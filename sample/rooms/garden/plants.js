import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from 'metaroom/procedural-texture.js';

// Foliage geometry shared by trees, shrubs, hedges and flower beds. Leaves are quads with
// an alpha-tested leaf texture; their normals follow the crown so it is shaded as one volume.
const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);

// cards: [{ position, facing, normal, size }]
function leafCards(cards, random) {
  const positions = [], normals = [], uvs = [], indices = [];
  const turn = new THREE.Quaternion(), roll = new THREE.Quaternion(), corner = new THREE.Vector3();
  cards.forEach(({ position, facing, normal, size }, i) => {
    turn.setFromUnitVectors(FORWARD, facing).multiply(roll.setFromAxisAngle(FORWARD, random() * Math.PI * 2));
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      corner.set((u - 0.5) * size, (v - 0.5) * size, 0).applyQuaternion(turn).add(position);
      positions.push(...corner);
      normals.push(...normal);
      uvs.push(u, v);
    }
    indices.push(4 * i, 4 * i + 1, 4 * i + 2, 4 * i, 4 * i + 2, 4 * i + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

// A leafy ball of radius 1.
export function foliageGeometry({ cards = 30, size = 0.95, seed = 1 } = {}) {
  const random = seededRandom(seed * 911 + 17);
  return leafCards(Array.from({ length: cards }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / cards;
    const angle = i * 2.399963 + random() * 0.5;
    const ring = Math.sqrt(1 - y * y);
    const out = new THREE.Vector3(Math.cos(angle) * ring, y, Math.sin(angle) * ring);
    const facing = out.clone().add(new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5)).normalize();
    return {
      position: out.clone().multiplyScalar(0.74 + random() * 0.2), facing,
      normal: out.clone().addScaledVector(UP, 0.25).normalize(), size: size * (0.8 + random() * 0.4)
    };
  }), random);
}

// Loose leaves over the inner face and top of a straight hedge, along X and facing +Z.
export function hedgeLeaves(length, height, seed) {
  const random = seededRandom(Math.abs(seed));
  return leafCards(Array.from({ length: Math.round(length * 3.4) }, (_, i) => {
    const top = i % 3 === 0;
    const normal = top ? new THREE.Vector3(0, 0.9, 0.44) : new THREE.Vector3(0, 0.45, 0.89);
    return {
      position: new THREE.Vector3((random() - 0.5) * length, top ? height : 0.12 + random() * (height - 0.2), top ? (random() - 0.5) * 0.4 : 0.3),
      facing: normal.clone().add(new THREE.Vector3((random() - 0.5) * 0.7, (random() - 0.5) * 0.7, 0)).normalize(),
      normal, size: 0.45 + random() * 0.25
    };
  }), random);
}

// One open blossom of radius r: two layers of kite-shaped petals around the origin.
export function blossomGeometry(r) {
  const positions = [], uvs = [];
  for (const [layer, count, scale, rise] of [[0, 6, 1, 0.25], [0.5, 5, 0.66, 0.5]]) {
    for (let i = 0; i < count; i++) {
      const a = ((i + layer) / count) * Math.PI * 2, half = (Math.PI / count) * 0.95;
      const at = (angle, d, y) => [Math.cos(angle) * d * r * scale, y * r * scale + layer * r * 0.12, Math.sin(angle) * d * r * scale];
      const left = at(a - half, 0.62, rise), right = at(a + half, 0.62, rise), tip = at(a, 1, rise * 1.5), base = at(a, 0, 0);
      positions.push(...base, ...right, ...left, ...left, ...right, ...tip);
      uvs.push(0.5, 0, 1, 0.5, 0, 0.5, 0, 0.5, 1, 0.5, 0.5, 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

// A clump of blossoms for flower beds, and the matching flower centres.
const CLUMP = [[0, 0.03, 0], [0.17, 0, 0.05], [-0.14, -0.01, 0.12], [-0.1, 0.01, -0.15], [0.09, -0.02, -0.17], [0.06, -0.03, 0.2]];
export function flowerClump() {
  const geometry = mergeGeometries(CLUMP.map(([x, y, z], i) =>
    blossomGeometry(0.085).rotateY(i).rotateX(z * 1.6).rotateZ(-x * 1.6).translate(x, y, z)));
  geometry.name = 'garden-flower-clump';
  return geometry;
}
export const clumpCentres = () =>
  mergeGeometries(CLUMP.map(([x, y, z]) => new THREE.SphereGeometry(0.02, 6, 4).translate(x, y + 0.028, z)));
