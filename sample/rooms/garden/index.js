import * as THREE from 'three';
import { freezeStatic, mergeStaticMeshes } from 'metaroom/static-batch.js';

export const GARDEN = { x: 0, z: -30, half: 14 };

export function createGarden(gardenGroup) {
  const group = new THREE.Group();
  gardenGroup.add(group);
  group.position.set(GARDEN.x, 0, GARDEN.z);
  const colliders = [];
  const material = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...options });
  const grass = material(0x64864a);
  const stone = material(0xbcb5a5);
  const edge = material(0x8d8a7e);
  const wood = material(0x79563b);
  const metal = material(0x39423e);
  const soil = material(0x514333);
  const leaves = [0x426b38, 0x557c40, 0x73934d].map((color) => material(color));
  const flowers = [0xd8b75e, 0xd18d9d, 0xe5dfcc].map((color) => material(color));
  const glow = material(0xffe5b1, { emissive: 0xffcf85, emissiveIntensity: 0.6 });

  function mesh(geometry, mat, x, y, z) {
    const object = new THREE.Mesh(geometry, mat);
    object.position.set(x, y, z);
    group.add(object);
    return object;
  }

  function box(x, y, z, w, h, d, mat) {
    return mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
  }

  function ground(x, z, w, d, mat, y) {
    const plane = mesh(new THREE.PlaneGeometry(w, d), mat, x, y, z);
    plane.rotation.x = -Math.PI / 2;
  }

  function solid(x, z, w, d) {
    colliders.push({
      minX: GARDEN.x + x - w / 2,
      maxX: GARDEN.x + x + w / 2,
      minZ: GARDEN.z + z - d / 2,
      maxZ: GARDEN.z + z + d / 2
    });
  }

  ground(0, 0, 28, 28, grass, 0.002);
  // Continuous paths connect both portals, the mirror and the central plaza.
  ground(0, 0, 4, 28, stone, 0.006);
  ground(3, -10, 2, 8, stone, 0.007);
  ground(0, 0, 28, 3, stone, 0.007);
  for (const side of [-1, 1]) {
    ground(side * 10, 0, 2, 24, stone, 0.008);
    ground(0, side * 11, 22, 2, stone, 0.009);
  }
  // Paving tiles are merged into static batches below.
  ground(0, 0, 12.2, 10.2, edge, 0.011);
  const tiles = [0xc9c2b4, 0xd4cdbf, 0xbdb7aa, 0xc5bfb2].map((color) => material(color));
  for (let x = 0; x < 12; x++) {
    for (let z = 0; z < 10; z++) {
      ground(x - 5.5, z - 4.5, 0.975, 0.975, tiles[(x * 7 + z * 3 + x * z) % tiles.length], 0.014);
    }
  }

  for (const side of [-1, 1]) {
    for (const z of [-7.5, 7.5]) {
      const x = side * 6;
      box(x, 0.14, z, 4.4, 0.28, 1.7, edge);
      box(x, 0.29, z, 4.15, 0.05, 1.45, soil);
      solid(x, z, 4.4, 1.7);
      for (let i = 0; i < 12; i++) {
        const fx = x - 1.8 + (i % 6) * 0.72;
        const fz = z + (i < 6 ? -0.38 : 0.38);
        mesh(new THREE.IcosahedronGeometry(0.23, 0), leaves[i % 3], fx, 0.43, fz);
        mesh(new THREE.IcosahedronGeometry(0.11, 0), flowers[(i + side + 3) % 3], fx, 0.65, fz);
      }
    }

    for (const z of [-9, -5, 5, 9]) {
      const x = side * 12.3;
      mesh(new THREE.CylinderGeometry(0.15, 0.24, 2.5, 8), wood, x, 1.25, z);
      mesh(new THREE.IcosahedronGeometry(1.3, 1), leaves[0], x, 3.1, z);
      mesh(new THREE.IcosahedronGeometry(0.95, 1), leaves[1], x - side * 0.5, 3.6, z + 0.25);
      solid(x, z, 0.5, 0.5);
    }

    for (const z of [-3.5, 3.5]) {
      const x = side * 7.1;
      box(x, 0.48, z, 0.65, 0.12, 1.8, wood);
      box(x + side * 0.28, 0.83, z, 0.1, 0.48, 1.8, wood);
      for (const dz of [-0.65, 0.65]) {
        box(x, 0.22, z + dz, 0.48, 0.44, 0.09, metal);
      }
      solid(x, z, 0.65, 1.8);
    }

    for (const z of [-9.5, 9.5]) {
      const x = side * 8.5;
      mesh(new THREE.CylinderGeometry(0.08, 0.12, 2.8, 8), metal, x, 1.4, z);
      box(x, 2.85, z, 0.35, 0.4, 0.35, glow);
      box(x, 3.09, z, 0.48, 0.08, 0.48, metal);
      solid(x, z, 0.3, 0.3);
    }
  }

  freezeStatic([group]);
  mergeStaticMeshes([group], new Set());
  return { colliders };
}
