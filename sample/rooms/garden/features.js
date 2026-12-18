import * as THREE from 'three';
import { seededRandom } from 'metaroom/procedural-texture.js';
import { GARDEN, GARDEN_PATHS, PLACES, centerline, pathContains } from './layout.js';
import { drawGardenMap } from './map.js';
import { bench, board, flowerBed, lamp, shrub, signboard, tree } from './kit.js';

// Lamp posts on the plaza rim behind the benches; the garden adds a light pool at each one.
export const LAMPS = [-1, 1].flatMap(sx => [-1, 1].map(sz => ({ x: sx * 4.95, z: sz * 4.95 })));
export const FOUNTAIN = { x: 0, z: 0 };
// Play equipment on the west court, placed by install.js.
export const PLAY = {
  board: { x: -18.9, z: 8.5 },
  penTable: { x: -17.2, z: 5.4 },
  rack: { x: -13.2, z: 12.2 }
};
// The stage screen faces west (-X), toward the avenue and the stage court.
export const STAGE = { x: 20.76, y: 3.25, z: 13, width: 8.8, height: 4.95 };

// Flat triangles in the XZ plane with garden-local UVs, so overlapping paved
// shapes continue the same stone pattern.
function flatGeometry(shapes) {
  const positions = [], uvs = [], indices = [];
  for (const { points, triangles, y } of shapes) {
    const base = positions.length / 3;
    for (const [x, z] of points) {
      positions.push(x, y, z);
      uvs.push(x, -z);
    }
    for (const i of triangles) indices.push(base + i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setIndex(indices);
  return geometry;
}
const circleSegments = radius => Math.max(24, Math.ceil(2 * Math.PI * radius / 0.35));
function discShape(x, z, radius, y) {
  const n = circleSegments(radius);
  const points = [[x, z]];
  const triangles = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI;
    points.push([x + Math.cos(a) * radius, z + Math.sin(a) * radius]);
    triangles.push(0, 1 + ((i + 1) % n), 1 + i);
  }
  return { points, triangles, y };
}
function ringShape(x, z, inner, outer, y) {
  const n = circleSegments(outer);
  const points = [];
  const triangles = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI;
    points.push([x + Math.cos(a) * inner, z + Math.sin(a) * inner], [x + Math.cos(a) * outer, z + Math.sin(a) * outer]);
    const j = (i + 1) % n;
    triangles.push(2 * i, 2 * j, 2 * i + 1, 2 * i + 1, 2 * j, 2 * j + 1);
  }
  return { points, triangles, y };
}
function stripShape(line, width, y) {
  const points = [];
  const triangles = [];
  line.forEach(([x, z], i) => {
    const [ax, az] = line[Math.max(0, i - 1)], [bx, bz] = line[Math.min(line.length - 1, i + 1)];
    const length = Math.hypot(bx - ax, bz - az) || 1;
    const nx = -(bz - az) / length * width / 2, nz = (bx - ax) / length * width / 2;
    points.push([x + nx, z + nz], [x - nx, z - nz]);
    if (i) triangles.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i);
  });
  return { points, triangles, y };
}
function rectShape(x, z, width, depth, y) {
  const w = width / 2, d = depth / 2;
  return { points: [[x - w, z - d], [x - w, z + d], [x + w, z + d], [x + w, z - d]], triangles: [0, 1, 2, 0, 2, 3], y };
}

// Grass, then every paved path in one stone mesh: courts, the promenade ring
// and smoothed walks with rounded ends.
export function paving(kit, m) {
  kit.ground(0, -9, 48, 66, m.grass, 0.002);
  const shapes = GARDEN_PATHS.flatMap((path, i) => {
    const y = 0.005 + i * 0.0012;
    if (path.kind === 'disc') return [discShape(path.x, path.z, path.radius, y)];
    if (path.kind === 'ring') return [ringShape(path.x, path.z, path.radius - path.width / 2, path.radius + path.width / 2, y)];
    if (path.kind === 'rect') return [rectShape(path.x, path.z, path.width, path.depth, y)];
    const line = centerline(path);
    return [stripShape(line, path.width, y), discShape(...line[0], path.width / 2, y), discShape(...line.at(-1), path.width / 2, y)];
  });
  kit.mesh(flatGeometry(shapes), m.stone, 0, 0, 0);
}

// Round fountain plaza: concentric tiled bands, benches facing the basin and rim lamps.
export function plaza(kit, m) {
  kit.mesh(flatGeometry([ringShape(0, 0, 7.05, 7.5, 0.03)]), m.edge, 0, 0, 0);
  for (let r = 2.1, k = 0; r < 7.05; r += 0.7, k++) {
    kit.mesh(flatGeometry([ringShape(0, 0, r, Math.min(7.05, r + 0.7), 0.028)]), m.tiles[k % m.tiles.length], 0, 0, 0);
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      bench(kit, m, sx * 4.2, sz * 4.2, { faceYaw: sz > 0 ? Math.PI : 0 });
      flowerBed(kit, m, sx * 6.5, sz * 6.5, { width: 2.4, depth: 1.3, columns: 4, offset: sx + sz + 3 });
    }
  }
  for (const { x, z } of LAMPS) lamp(kit, m, x, z);
}

// Two-tier basin at the plaza centre; the animated water is added later.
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
}

// Flower garden on the north-west lawn, reached by the flower walk.
export function flowerGarden(kit, m) {
  for (const x of [-17, -13]) flowerBed(kit, m, x, -15.8, { width: 3.2, columns: 5, offset: x });
  bench(kit, m, -15, -13, { faceYaw: Math.PI, back: false });
}

// Outer park: a shaded pavilion, a woodland edge and a low meadow.
export function park(kit, m) {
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
      // Crowns would pierce the stage wall on the east side.
      if (Math.abs(z) < 2 || (side > 0 && z > 6 && z < 20)) continue;
      const x = side * (22 + (i % 2) * 0.5);
      const h = 2.6 + (i % 3) * 0.4;
      kit.mesh(kit.cylinder(0.16, 0.27, h, 8), m.wood, x, h / 2, z);
      kit.mesh(kit.ico(1.5, 1), m.leaves[i % 3], x, h + 0.5, z).scale.set(0.9, 1.2, 1);
      kit.solid(x, z, 0.6, 0.6);
    }
  }
  // A clipped hedge just outside the walkable bounds hides where the lawn ends.
  kit.box(0, 0.65, 24.35, 49.2, 1.3, 0.6, m.hedge);
  for (const side of [-1, 1]) kit.box(side * 24.35, 0.65, -9, 0.6, 1.3, 66, m.hedge);
  for (let i = 0; i < 36; i++) {
    kit.mesh(kit.ico(0.13, 0), m.flowers[i % 3], -18 + (i % 9) * 0.65, 0.18, 15 + Math.floor(i / 9) * 0.65);
  }
}

// The surfaces that plugins attach to exist from the start; the rest of the garden is built later.
export function stageScreen(kit) {
  const { x, y, z, width, height } = STAGE;
  // Interactive surfaces stay out of static batches (they are named).
  // The idle face tells visitors what the screen is for; the screen plugin restores it after playback.
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 576;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#101010';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#eeeeee';
  ctx.font = '48px sans-serif';
  ctx.fillText('Garden Display', canvas.width / 2, canvas.height / 2 - 30);
  ctx.fillStyle = '#b0b0b0';
  ctx.font = '26px sans-serif';
  ctx.fillText('近づいて「ディスプレイを開く」を選択', canvas.width / 2, canvas.height / 2 + 30);
  const idle = new THREE.CanvasTexture(canvas);
  idle.colorSpace = THREE.SRGBColorSpace;
  const screen = kit.mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: idle }), x - 0.04, y, z);
  screen.rotation.y = -Math.PI / 2;
  screen.name = 'garden-stage-screen';
  return screen;
}

export function whiteboard(kit) {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 384;
  // The paint plugin reads the pixels back; keep them on the CPU side.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 768, 384);
  const boardTexture = new THREE.CanvasTexture(canvas);
  boardTexture.colorSpace = THREE.SRGBColorSpace;
  const { board: wb } = PLAY;
  const face = kit.mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial({ map: boardTexture }), wb.x + 0.09, 1.6, wb.z);
  face.rotation.y = Math.PI / 2;
  face.name = 'garden-whiteboard';
  return boardTexture;
}

// Stage court on the east lawn: a large video wall facing the avenue, with audience benches.
export function stage(kit, m) {
  const { x, y, z, width, height } = STAGE;
  kit.ground(19.4, z, 2.8, 10.6, m.stage, 0.03);
  kit.ground(19.4, z, 2.5, 10.3, m.wood, 0.036);
  kit.box(x + 0.14, 3.05, z, 0.2, 6.1, 10.6, m.stage);
  kit.solid(x + 0.14, z, 0.2, 10.6);
  kit.box(x + 0.02, y, z, 0.06, height + 0.25, width + 0.25, m.metal);
  for (const dz of [-5.4, 5.4]) {
    kit.box(x - 0.2, 3, z + dz, 0.24, 6, 0.24, m.metal);
    kit.box(x - 0.35, 5.9, z + dz, 0.45, 0.24, 0.38, m.glow);
    kit.solid(x - 0.2, z + dz, 0.3, 0.3);
  }
  kit.box(x - 0.2, 6.15, z, 0.24, 0.16, 11.2, m.metal);
  // Two rows face the screen (+X) on either side of the central aisle.
  for (const bx of [14, 16.4]) {
    for (const bz of [10.6, 15.4]) bench(kit, m, bx, bz, { length: 2.4, faceYaw: Math.PI / 2, seats: 3, spacing: 0.8 });
  }
}

// Mirror lounge on the east lawn. The reflector itself is created by the mirror plugin.
export function mirrorLounge(kit, m) {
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

// West courts: a play court with the whiteboard, pen table and ball rack, and a photo arch.
export function westCourts(kit, m) {
  for (const x of [-16.7, -12.3]) {
    kit.box(x, 1.65, -8.5, 0.4, 3.3, 0.4, m.accent);
    kit.solid(x, -8.5, 0.4, 0.4);
  }
  kit.box(-14.5, 3.25, -8.5, 4.8, 0.4, 0.4, m.accent);
  kit.mesh(new THREE.TorusGeometry(0.65, 0.12, 8, 24), m.glow, -14.5, 3.25, -8.22).rotation.z = Math.PI / 4;

  // The whiteboard stands on the court's west edge, facing east.
  const { board: wb, penTable, rack } = PLAY;
  kit.box(wb.x, 1.6, wb.z, 0.15, 2.2, 4.2, m.metal);
  for (const dz of [-1.8, 1.8]) kit.box(wb.x, 0.55, wb.z + dz, 0.3, 1.1, 0.15, m.metal);
  kit.solid(wb.x, wb.z, 0.3, 4.2);

  kit.box(penTable.x, 0.78, penTable.z, 1.4, 0.12, 0.65, m.wood);
  for (const dx of [-0.55, 0.55]) kit.box(penTable.x + dx, 0.36, penTable.z, 0.12, 0.72, 0.5, m.metal);
  kit.solid(penTable.x, penTable.z, 1.4, 0.65);
  // Open-front ball rack facing the court centre (-Z), with a low shelf and side rails.
  kit.box(rack.x, 0.13, rack.z, 2.2, 0.18, 0.8, m.wood);
  kit.box(rack.x, 0.55, rack.z + 0.35, 2.2, 0.65, 0.1, m.metal);
  for (const dx of [-1.05, 1.05]) kit.box(rack.x + dx, 0.43, rack.z, 0.1, 0.7, 0.8, m.metal);
  kit.solid(rack.x, rack.z, 2.2, 0.8);
}

// Entrance court: the garden map facing arrivals, a stage pointer and the member board.
export function entrance(kit, m) {
  const here = { x: -4.4, z: 16.5 };
  board(kit, m, here.x, here.z - 1, {
    width: 2.6, height: 3.2, pixels: 240, name: 'garden-map',
    paint: (ctx, w, h) => drawGardenMap(ctx, w, h, here)
  });
  // signboard(kit, m, 5.6, 20.9, 'ステージ・動画 →', ['スクリーンの前で', '「動画再生」を選択'], { width: 2.2, height: 1.1 });
  return signboard(kit, m, 4.4, 15.2, '参加者一覧', ['オフライン'], { yaw: -Math.PI / 2 });
}

// Trees on open lawn: a jittered grid that keeps clear of paths, places and furniture.
export function scatterTrees(kit, m) {
  const random = seededRandom(4127);
  const local = kit.colliders.map(b => ({ minX: b.minX - GARDEN.x, maxX: b.maxX - GARDEN.x, minZ: b.minZ - GARDEN.z, maxZ: b.maxZ - GARDEN.z }));
  const near = (x, z, pad) => local.some(b => x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad);
  const zones = [[10, 7, 22, 19.5], [12.5, -5.5, 19, 5.5], [-20, 3.5, -9, 13.5]];
  let k = 0;
  for (let gz = -19; gz <= 21; gz += 4.4) {
    for (let gx = -20; gx <= 20; gx += 4.4) {
      const x = gx + (random() - 0.5) * 2.4, z = gz + (random() - 0.5) * 2.4;
      if (Math.abs(x) > 20.5 || GARDEN_PATHS.some(p => pathContains(p, x, z, 1.8))) continue;
      if (Object.values(PLACES).some(p => Math.hypot(p.x - x, p.z - z) < 3.2)) continue;
      if (zones.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && z > z0 && z < z1) || near(x, z, 1.6)) continue;
      if (k % 3 === 2) shrub(kit, m, x, z, k);
      else tree(kit, m, x, z, { height: 2.2 + random() * 0.9, crown: 1.1 + random() * 0.4, leaves: k, lean: random() - 0.5 });
      k++;
    }
  }
}
