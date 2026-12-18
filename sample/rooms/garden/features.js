import * as THREE from 'three';
import { GARDEN_PATHS } from './layout.js';
import { bench, flowerBed, lamp, shrub, signboard, tree } from './kit.js';

// Lamp posts beside the plaza; the garden adds a light pool at each one.
export const LAMPS = [-8.5, 8.5].flatMap(x => [-9.5, 9.5].map(z => ({ x, z })));
export const PEN_TABLE_Z = 7.6;
export const FOUNTAIN = { x: -5.5, z: -15 };

// The union of paved rectangles, partitioned into non-overlapping tiles.
// Shared world-space UVs keep the stone pattern continuous at junctions.
export function paving(kit, m) {
  kit.ground(0, -9, 48, 66, m.grass, 0.002);
  const xs = [...new Set(GARDEN_PATHS.flatMap(p => [p.x - p.width / 2, p.x + p.width / 2]))].sort((a, b) => a - b);
  const zs = [...new Set(GARDEN_PATHS.flatMap(p => [p.z - p.depth / 2, p.z + p.depth / 2]))].sort((a, b) => a - b);
  const positions = [], uvs = [], indices = [];
  for (let j = 0; j < zs.length - 1; j++) {
    for (let i = 0; i < xs.length - 1; i++) {
      const x0 = xs[i], x1 = xs[i + 1], z0 = zs[j], z1 = zs[j + 1];
      const x = (x0 + x1) / 2, z = (z0 + z1) / 2;
      if (!GARDEN_PATHS.some(p => Math.abs(x - p.x) < p.width / 2 && Math.abs(z - p.z) < p.depth / 2)) continue;
      const base = positions.length / 3;
      for (const [px, pz] of [[x0, z0], [x0, z1], [x1, z1], [x1, z0]]) {
        positions.push(px, 0.006, pz);
        uvs.push(px, -pz);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  kit.mesh(geometry, m.stone, 0, 0, 0);
}

// Central plaza: chequered tiles, flower beds, benches, lamps and an avenue of trees.
export function plaza(kit, m) {
  kit.ground(0, 0, 12.2, 10.2, m.edge, 0.011);
  for (let x = 0; x < 12; x++) {
    for (let z = 0; z < 10; z++) {
      kit.ground(x - 5.5, z - 4.5, 0.975, 0.975, m.tiles[(x * 7 + z * 3 + x * z) % m.tiles.length], 0.014);
    }
  }
  for (const side of [-1, 1]) {
    for (const z of [-7.5, 7.5]) flowerBed(kit, m, side * 7, z, { offset: side + 3 });
    for (const z of [-9, -5, 5, 9]) tree(kit, m, side * 12.3, z, { lean: side });
    for (const z of [-3.5, 3.5]) bench(kit, m, side * 7.1, z, { faceYaw: -side * Math.PI / 2 });
    // Low shrubs frame the outer lawn without obstructing the mirror or gates.
    for (const z of [-7.2, -3.8, 3.8, 7.2, 12.5]) {
      if (Math.abs(z - side * 11) >= 2) shrub(kit, m, side * 13.1, z, Math.round(Math.abs(z) * 10));
    }
  }
  for (const { x, z } of LAMPS) lamp(kit, m, x, z);
}

// Two-tier basin beside the northern path; the animated water is added later.
export function fountain(kit, m) {
  const { x, z } = FOUNTAIN;
  kit.mesh(new THREE.CylinderGeometry(1.65, 1.75, 0.35, 64), m.basin, x, 0.175, z);
  kit.mesh(new THREE.CylinderGeometry(1.47, 1.47, 0.025, 32), m.water, x, 0.36, z);
  kit.mesh(new THREE.TorusGeometry(1.56, 0.09, 12, 64), m.wetBasin, x, 0.39, z).rotation.x = -Math.PI / 2;
  kit.mesh(new THREE.CylinderGeometry(0.22, 0.45, 0.85, 32), m.basin, x, 0.75, z);
  kit.mesh(new THREE.CylinderGeometry(0.65, 0.32, 0.1, 48), m.wetBasin, x, 1.17, z);
  kit.mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.025, 48), m.water, x, 1.235, z);
  kit.mesh(new THREE.TorusGeometry(0.6, 0.045, 10, 48), m.wetBasin, x, 1.25, z).rotation.x = -Math.PI / 2;
  kit.solid(x, z, 3.5, 3.5);
  // Benches on the court face the basin from north and south.
  bench(kit, m, x, z - 3, { faceYaw: 0 });
  bench(kit, m, x, z + 3, { faceYaw: Math.PI });
}

// Flower garden in the north-west lawn, balancing the pavilion opposite.
export function flowerGarden(kit, m) {
  for (const x of [-17, -13]) flowerBed(kit, m, x, -15.8, { width: 3.2, columns: 5, offset: x });
  bench(kit, m, -15, -13, { faceYaw: Math.PI, back: false });
}

// Outer park: a shaded pavilion, a woodland edge and a low meadow.
export function park(kit, m) {
  kit.ground(15, -15, 7, 6, m.gravel, 0.012);
  for (const dx of [-2.7, 2.7]) {
    for (const dz of [-2.1, 2.1]) {
      kit.box(15 + dx, 1.5, -15 + dz, 0.22, 3, 0.22, m.wood);
      kit.solid(15 + dx, -15 + dz, 0.24, 0.24);
    }
  }
  kit.mesh(new THREE.CylinderGeometry(0.15, 4.1, 1.25, 4), m.roof, 15, 3.6, -15).rotation.y = Math.PI / 4;
  kit.box(15, 0.75, -15, 1.6, 0.12, 0.8, m.wood);
  kit.box(15, 0.35, -15, 0.16, 0.7, 0.16, m.metal);
  kit.solid(15, -15, 1.6, 0.8);
  bench(kit, m, 15, -16.2, { faceYaw: 0, back: false, spacing: 0.9, approachYaw: Math.PI });
  bench(kit, m, 15, -13.8, { faceYaw: Math.PI, back: false, spacing: 0.9, approachYaw: 0 });

  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const z = -19 + i * 4.75;
      if (Math.abs(z) < 2) continue;
      const x = side * (22 + (i % 2) * 0.5);
      const h = 2.6 + (i % 3) * 0.4;
      kit.mesh(kit.cylinder(0.16, 0.27, h, 8), m.wood, x, h / 2, z);
      kit.mesh(kit.ico(1.5, 1), m.leaves[i % 3], x, h + 0.5, z).scale.set(0.9, 1.2, 1);
      kit.solid(x, z, 0.6, 0.6);
    }
  }
  for (let i = 0; i < 36; i++) {
    kit.mesh(kit.ico(0.13, 0), m.flowers[i % 3], -18 + (i % 9) * 0.65, 0.18, 15 + Math.floor(i / 9) * 0.65);
  }
}

// Social plaza: a walk-on stage with a video screen and audience benches.
export function stage(kit, m) {
  kit.ground(8.5, 15, 12, 5, m.stage, 0.018);
  kit.ground(8.5, 15, 11.6, 4.6, m.wood, 0.032);
  kit.box(8.5, 1.65, 17.5, 11, 3.3, 0.2, m.stage);
  kit.solid(8.5, 17.5, 11, 0.2);
  kit.box(8.5, 1.9, 17.37, 7.4, 2.5, 0.06, m.metal);
  for (const x of [3.3, 13.7]) {
    kit.box(x, 1.8, 17.2, 0.24, 3.6, 0.24, m.metal);
    kit.box(x, 3.5, 16.95, 0.38, 0.24, 0.45, m.glow);
    kit.solid(x, 17.2, 0.3, 0.3);
  }
  kit.box(8.5, 3.5, 17.2, 10.6, 0.16, 0.24, m.metal);
  // Benches face the screen (+Z), leaving the central stage approach open.
  for (const x of [5.2, 12.8]) bench(kit, m, x, 13.3, { length: 2.4, faceYaw: 0, seats: 3, spacing: 0.8, approachYaw: 0 });
  // Interactive surfaces stay out of static batches (they are named).
  const screen = kit.mesh(new THREE.PlaneGeometry(7.2, 2.4), new THREE.MeshBasicMaterial({ color: 0x101820 }), 8.5, 1.9, 17.32);
  screen.rotation.y = Math.PI;
  screen.name = 'garden-stage-screen';
  return screen;
}

// Mirror lounge on the east lawn. The reflector itself is created by the mirror plugin.
export function mirrorLounge(kit, m) {
  kit.ground(15, 0, 7, 10, m.stone, 0.013);
  kit.box(18.2, 1.55, 0, 0.22, 3.1, 8.4, m.stage);
  kit.solid(18.2, 0, 0.22, 8.4);
  for (const z of [-3.8, 3.8]) {
    const s = Math.sign(z);
    kit.box(15.5, 0.26, z, 3.2, 0.52, 0.8, m.wood);
    kit.box(15.5, 0.54, z, 3.1, 0.12, 0.76, m.cushion);
    kit.box(15.5, 0.82, z + s * 0.34, 3.2, 0.48, 0.14, m.cushion);
    kit.solid(15.5, z, 3.2, 0.8);
    for (const dx of [-1, 0, 1]) kit.seat(15.5 + dx, z - s * 0.12, 0.6, z < 0 ? 0 : Math.PI);
  }
}

// West lawn: photo arch, whiteboard, equipment table, ball rack and play lawn.
export function westLawn(kit, m) {
  kit.ground(-16, -8, 7, 6, m.gravel, 0.013);
  for (const x of [-18.2, -13.8]) {
    kit.box(x, 1.65, -8, 0.4, 3.3, 0.4, m.accent);
    kit.solid(x, -8, 0.4, 0.4);
  }
  kit.box(-16, 3.25, -8, 5.4, 0.4, 0.4, m.accent);
  kit.mesh(new THREE.TorusGeometry(0.65, 0.12, 8, 24), m.glow, -16, 3.25, -7.72).rotation.z = Math.PI / 4;

  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 768, 384);
  const boardTexture = new THREE.CanvasTexture(canvas);
  boardTexture.colorSpace = THREE.SRGBColorSpace;
  kit.box(-16, 1.6, 5, 4.2, 2.2, 0.15, m.metal);
  kit.mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial({ map: boardTexture }), -16, 1.6, 5.09).name = 'garden-whiteboard';
  for (const x of [-17.8, -14.2]) kit.box(x, 0.55, 5, 0.15, 1.1, 0.3, m.metal);
  kit.solid(-16, 5, 4.2, 0.3);

  kit.ground(-16, 7.2, 5.5, 3.4, m.gravel, 0.014);
  // The pen table stands back from the board so visitors can reach both.
  kit.box(-16, 0.78, PEN_TABLE_Z, 1.4, 0.12, 0.65, m.wood);
  for (const dx of [-0.55, 0.55]) kit.box(-16 + dx, 0.36, PEN_TABLE_Z, 0.12, 0.72, 0.5, m.metal);
  kit.solid(-16, PEN_TABLE_Z, 1.4, 0.65);
  // Open-front ball rack, with a low shelf and side rails.
  kit.box(-14, 0.13, 8.8, 2.2, 0.18, 0.8, m.wood);
  kit.box(-14, 0.55, 8.45, 2.2, 0.65, 0.1, m.metal);
  for (const dx of [-1.05, 1.05]) kit.box(-14 + dx, 0.43, 8.8, 0.1, 0.7, 0.8, m.metal);
  kit.solid(-14, 8.8, 2.2, 0.8);
  kit.ground(-16, 12, 8, 4, m.gravel, 0.011);
  return boardTexture;
}

export function signs(kit, m) {
  signboard(kit, m, -5, 17, '公園案内', [
    '北：ホテル・部室',
    '南：ロビー',
    '東：鏡・休憩所',
    '西：お絵かき・ボール・撮影',
    '中央：広場',
    '南東：ステージ・動画再生'
  ]);
  // Faces the stage approach, outside the main north-south walkway.
  signboard(kit, m, 5, 8.8, '動画スクリーン', ['ステージ正面へ進む', '動画再生を選択', 'YouTube / MP4']);
  return signboard(kit, m, 5, 22, '参加者一覧', ['オフライン']);
}
