import * as THREE from 'three';
import { addFountainWater } from './water.js';
import { createFountainJets } from './fountain.js';
import { GARDEN_PATHS, walkwayConflicts, unreachableDestinations, reachabilityGrid } from './layout.js';
import { freezeStatic, mergeStaticMeshes } from 'metaroom/static-batch.js';

import { createHotelExterior, HOTEL_SITE } from './hotel.js';
export { HOTEL_SITE };
export const GARDEN = { x: 0, z: -40, half: 24, north: 42 };

function surfaceTexture(kind, repeat) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  let seed = 1947;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.fillStyle = '#dedede';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const x = random() * 256;
    const y = random() * 256;
    const shade = Math.floor(155 + random() * 100);
    ctx.fillStyle = 'rgb(' + shade + ',' + shade + ',' + shade + ')';
    if (kind === 'grass') ctx.fillRect(x, y, 1 + random() * 2, 2 + random() * 5);
    else if (kind === 'wood') ctx.fillRect(x, y, 8 + random() * 48, 0.5 + random() * 1.5);
    else ctx.fillRect(x, y, 1 + random() * 3, 1 + random() * 3);
  }
  if (kind === 'wood') {
    for (let i = 0; i < 35; i++) {
      const y = random() * 256;
      ctx.strokeStyle = '#55555525';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(85, y - 6, 170, y + 6, 256, y);
      ctx.stroke();
    }
  }
  if (kind === 'stone') {
    ctx.strokeStyle = '#77777735';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, 256, 256);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 4;
  return texture;
}

export function createGarden(gardenGroup, { loadTextures = true } = {}) {
  const group = new THREE.Group();
  gardenGroup.add(group);
  group.position.set(GARDEN.x, 0, GARDEN.z);
  const colliders = [];
  const seats = [];
  const material = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...options });
  const grass = material(0x64864a, { map: surfaceTexture('grass', 1) });
  const water = material(0x5599ad, { roughness: 0.24, metalness: 0.15 });
  const basin = material(0xa9aaa1, { map: surfaceTexture('stone', 2), roughness: .82 });
  const wetBasin = material(0x858a80, { map: basin.map, roughness: .38 });
  const stoneMap = surfaceTexture('stone', 1);
  const stone = material(0xbcb5a5, { map: stoneMap });
  const edge = material(0x8d8a7e);
  const loader = new THREE.TextureLoader();
  for (const [name, mat] of loadTextures ? [['grass', grass], ['stone', stone]] : []) {
    Promise.all(['color', 'normal', 'roughness'].map(kind => loader.loadAsync(import.meta.env.BASE_URL + 'garden-materials/' + name + '-' + kind + '.jpg'))).then(([color, normal, roughness]) => {
      for (const texture of [color, normal, roughness]) {
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.anisotropy = 4;
      }
      color.colorSpace = THREE.SRGBColorSpace;
      mat.map = color;
      mat.normalMap = normal;
      mat.roughnessMap = roughness;
      mat.normalScale.set(.65, .65);
      mat.needsUpdate = true;
      if (name === 'stone') {
        for (const target of [basin, wetBasin]) {
          target.map = color;
          target.normalMap = normal;
          target.normalScale.set(.45, .45);
          if (target === basin) target.roughnessMap = roughness;
          target.needsUpdate = true;
        }
      }
    }).catch(() => { /* retain procedural offline fallback */ });
  }
  const wood = material(0x79563b, { map: surfaceTexture('wood', 1) });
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
    const geometry = new THREE.PlaneGeometry(w, d);
    if (mat === grass || mat === stone || mat === wood) {
      const uv = geometry.attributes.uv;
      const scale = mat === grass ? 0.8 : mat === stone ? 1 : 0.5;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w * scale, uv.getY(i) * d * scale);
    }
    const plane = mesh(geometry, mat, x, y, z);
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

  ground(0, -9, 48, 66, grass, 0.002);
  // Partition the union of paved rectangles into non-overlapping tiles.
  // Shared world-space UVs keep the stone pattern continuous at junctions.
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
  const paving = new THREE.BufferGeometry();
  paving.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  paving.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  paving.setIndex(indices);
  paving.computeVertexNormals();
  mesh(paving, stone, 0, 0, 0);
  const createHotelAnimation = createHotelExterior({ box, mesh, ground, solid, material, stone, grass, leaves, glow, flowers, group,
    addSeat: (x, z, seatY, faceYaw) => seats.push({ x: GARDEN.x + x, wz: GARDEN.z + z, seatY, faceYaw }) });
  // Paving tiles are merged into static batches below.
  ground(0, 0, 12.2, 10.2, edge, 0.011);
  const tiles = [0xc9c2b4, 0xd4cdbf, 0xbdb7aa, 0xc5bfb2].map((color) => material(color, { map: stoneMap }));
  for (let x = 0; x < 12; x++) {
    for (let z = 0; z < 10; z++) {
      ground(x - 5.5, z - 4.5, 0.975, 0.975, tiles[(x * 7 + z * 3 + x * z) % tiles.length], 0.014);
    }
  }

  for (const side of [-1, 1]) {
    for (const z of [-7.5, 7.5]) {
      const x = side * 7;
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
      for (const dz of [-0.43, 0.43]) {
        seats.push({ x: GARDEN.x + x - side * 0.08, wz: GARDEN.z + z + dz, seatY: 0.54, faceYaw: -side * Math.PI / 2 });
      }
    }

    for (const z of [-9.5, 9.5]) {
      const x = side * 8.5;
      mesh(new THREE.CylinderGeometry(0.08, 0.12, 2.8, 8), metal, x, 1.4, z);
      box(x, 2.85, z, 0.35, 0.4, 0.35, glow);
      box(x, 3.09, z, 0.48, 0.08, 0.48, metal);
      solid(x, z, 0.3, 0.3);
    }
  }

  // A fountain beside the northern path, leaving both portal approaches open.
  const fountainX = -5.5;
  const fountainZ = -15;
  mesh(new THREE.CylinderGeometry(1.65, 1.75, 0.35, 64), basin, fountainX, 0.175, fountainZ);
  mesh(new THREE.CylinderGeometry(1.47, 1.47, 0.025, 32), water, fountainX, 0.36, fountainZ);
  const rim = mesh(new THREE.TorusGeometry(1.56, 0.09, 12, 64), wetBasin, fountainX, 0.39, fountainZ);
  rim.rotation.x = -Math.PI / 2;
  mesh(new THREE.CylinderGeometry(0.22, 0.45, 0.85, 32), basin, fountainX, 0.75, fountainZ);
  mesh(new THREE.CylinderGeometry(0.65, 0.32, 0.18, 48), wetBasin, fountainX, 1.2, fountainZ);
  mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.025, 24), water, fountainX, 1.3, fountainZ);
  solid(fountainX, fountainZ, 3.5, 3.5);

  // Low shrubs frame the outer lawn without obstructing the mirror or gates.
  for (const side of [-1, 1]) {
    for (const z of [-7.2, -3.8, 3.8, 7.2, 12.5]) {
      const x = side * 13.1;
      if (Math.abs(z - side * 11) < 2) continue;
      const shrub = mesh(new THREE.IcosahedronGeometry(0.55, 1), leaves[(Math.round(Math.abs(z) * 10)) % 3], x, 0.42, z);
      shrub.scale.set(1, 0.85, 1.35);
      solid(x, z, 1.1, 1.4);
    }
  }
  // Additional canopy clusters soften the regular silhouette of the trees.
  for (const side of [-1, 1]) {
    for (const z of [-9, -5, 5, 9]) {
      const crown = mesh(new THREE.IcosahedronGeometry(0.85, 1), leaves[2], side * 12.3 + side * 0.35, 3.35, z - 0.65);
      crown.scale.set(1.15, 0.85, 1);
    }
  }

  // Outer park: open lawns, a shaded pavilion and a woodland edge.
  const roof = material(0x52665e);
  const gravel = material(0xc9bd9e);
  ground(15, -15, 7, 6, gravel, 0.012);
  for (const dx of [-2.7, 2.7]) {
    for (const dz of [-2.1, 2.1]) {
      box(15 + dx, 1.5, -15 + dz, 0.22, 3, 0.22, wood);
      solid(15 + dx, -15 + dz, 0.24, 0.24);
    }
  }
  const canopy = mesh(new THREE.CylinderGeometry(0.15, 4.1, 1.25, 4), roof, 15, 3.6, -15);
  canopy.rotation.y = Math.PI / 4;
  box(15, 0.75, -15, 1.6, 0.12, 0.8, wood);
  box(15, 0.35, -15, 0.16, 0.7, 0.16, metal);
  solid(15, -15, 1.6, 0.8);
  for (const z of [-16.2, -13.8]) {
    box(15, 0.45, z, 1.8, 0.12, 0.55, wood);
    for (const dx of [-0.65, 0.65]) box(15 + dx, 0.2, z, 0.1, 0.4, 0.4, metal);
    solid(15, z, 1.8, 0.55);
    for (const dx of [-0.45, 0.45]) {
      seats.push({ x: GARDEN.x + 15 + dx, wz: GARDEN.z + z, seatY: 0.51, faceYaw: z < -15 ? 0 : Math.PI, approachYaw: z < -15 ? Math.PI : 0 });
    }
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const z = -19 + i * 4.75;
      if (Math.abs(z) < 2) continue;
      const x = side * (22 + (i % 2) * 0.5);
      const h = 2.6 + (i % 3) * 0.4;
      mesh(new THREE.CylinderGeometry(0.16, 0.27, h, 8), wood, x, h / 2, z);
      const crown = mesh(new THREE.IcosahedronGeometry(1.5, 1), leaves[i % 3], x, h + 0.5, z);
      crown.scale.set(0.9, 1.2, 1);
      solid(x, z, 0.6, 0.6);
    }
  }
  // A low meadow on the opposite side keeps room for gatherings.
  for (let i = 0; i < 36; i++) {
    const x = -18 + (i % 9) * 0.65;
    const z = 15 + Math.floor(i / 9) * 0.65;
    mesh(new THREE.IcosahedronGeometry(0.13, 0), flowers[i % 3], x, 0.18, z);
  }

  // Social plaza: a walk-on stage, audience seating and a mirror lounge.
  const stage = material(0x505b61);
  const cushion = material(0x537c79);
  const accent = material(0xe4c68a);
  ground(8.5, 15, 12, 5, stage, 0.018);
  ground(8.5, 15, 11.6, 4.6, wood, 0.032);
  box(8.5, 1.65, 17.5, 11, 3.3, 0.2, stage);
  solid(8.5, 17.5, 11, 0.2);
  box(8.5, 1.9, 17.37, 7.4, 2.5, 0.06, metal);
  for (const x of [3.3, 13.7]) {
    box(x, 1.8, 17.2, 0.24, 3.6, 0.24, metal);
    box(x, 3.5, 16.95, 0.38, 0.24, 0.45, glow);
    solid(x, 17.2, 0.3, 0.3);
  }
  box(8.5, 3.5, 17.2, 10.6, 0.16, 0.24, metal);

  // Audience benches face the screen (+Z), leaving the central stage approach open.
  for (const x of [5.2, 12.8]) {
    const z = 13.3;
    box(x, 0.45, z, 2.4, 0.12, 0.65, wood);
    box(x, 0.78, z - 0.28, 2.4, 0.48, 0.1, wood);
    for (const dx of [-0.9, 0.9]) box(x + dx, 0.2, z, 0.12, 0.4, 0.5, metal);
    solid(x, z, 2.4, 0.65);
    for (const dx of [-0.8, 0, 0.8]) {
      seats.push({ x: GARDEN.x + x + dx, wz: GARDEN.z + z, seatY: 0.51, faceYaw: 0, approachYaw: 0 });
    }
  }

  // Mirror lounge on the east lawn. The reflector itself is created in main.js.
  ground(15, 0, 7, 10, stone, 0.013);
  box(18.2, 1.55, 0, 0.22, 3.1, 8.4, stage);
  solid(18.2, 0, 0.22, 8.4);
  for (const z of [-3.8, 3.8]) {
    box(15.5, 0.26, z, 3.2, 0.52, 0.8, wood);
    box(15.5, 0.54, z, 3.1, 0.12, 0.76, cushion);
    box(15.5, 0.82, z + Math.sign(z) * 0.34, 3.2, 0.48, 0.14, cushion);
    solid(15.5, z, 3.2, 0.8);
    for (const dx of [-1, 0, 1]) {
      seats.push({ x: GARDEN.x + 15.5 + dx, wz: GARDEN.z + z - Math.sign(z) * 0.12, seatY: 0.6, faceYaw: z < 0 ? 0 : Math.PI });
    }
  }

  // Photo arch on the west lawn, with room for a group in front.
  ground(-16, -8, 7, 6, gravel, 0.013);
  for (const x of [-18.5, -13.5]) {
    box(x, 1.65, -8, 0.4, 3.3, 0.4, accent);
    solid(x, -8, 0.4, 0.4);
  }
  box(-16, 3.25, -8, 5.4, 0.4, 0.4, accent);
  const emblem = mesh(new THREE.TorusGeometry(0.65, 0.12, 8, 24), glow, -16, 3.25, -7.72);
  emblem.rotation.z = Math.PI / 4;

  // Interactive surfaces are owned by their respective plugins, not static batches.
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 768;
  boardCanvas.height = 384;
  const boardContext = boardCanvas.getContext('2d');
  boardContext.fillStyle = '#f8fafc';
  boardContext.fillRect(0, 0, 768, 384);
  const boardTexture = new THREE.CanvasTexture(boardCanvas);
  boardTexture.colorSpace = THREE.SRGBColorSpace;
  box(-16, 1.6, 5, 4.2, 2.2, 0.15, metal);
  const board = mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial({ map: boardTexture }), -16, 1.6, 5.09);
  board.name = 'garden-whiteboard';
  for (const x of [-17.8, -14.2]) box(x, 0.55, 5, 0.15, 1.1, 0.3, metal);
  solid(-16, 5, 4.2, 0.3);
  const screen = mesh(new THREE.PlaneGeometry(7.2, 2.4), new THREE.MeshBasicMaterial({ color: 0x101820 }), 8.5, 1.9, 17.32);
  screen.rotation.y = Math.PI;
  screen.name = 'garden-stage-screen';

  // Equipment station beside the whiteboard and open play lawn.
  ground(-16, 7.2, 5.5, 3.4, gravel, 0.014);
  box(-16, 0.78, 6.5, 1.4, 0.12, 0.65, wood);
  for (const dx of [-0.55, 0.55]) box(-16 + dx, 0.36, 6.5, 0.12, 0.72, 0.5, metal);
  solid(-16, 6.5, 1.4, 0.65);
  // Open-front ball rack, with a low shelf and side rails.
  box(-14, 0.13, 8.8, 2.2, 0.18, 0.8, wood);
  box(-14, 0.55, 8.45, 2.2, 0.65, 0.1, metal);
  for (const dx of [-1.05, 1.05]) box(-14 + dx, 0.43, 8.8, 0.1, 0.7, 0.8, metal);
  solid(-14, 8.8, 2.2, 0.8);
  ground(-16, 12, 8, 4, gravel, 0.011);

  function sign(x, z, title, lines) {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const draw = (rows) => {
      ctx.fillStyle = '#203c36';
      ctx.fillRect(0, 0, 768, 512);
      ctx.fillStyle = '#f3e8ce';
      ctx.font = 'bold 42px sans-serif';
      ctx.fillText(title, 36, 65, 696);
      ctx.fillRect(36, 88, 696, 2);
      ctx.font = '30px sans-serif';
      rows.slice(0, 9).forEach((line, i) => ctx.fillText(line, 36, 135 + i * 40, 696));
      texture.needsUpdate = true;
    };
    draw(lines);
    box(x, 1.65, z, 3.2, 2.2, 0.15, wood);
    const face = mesh(new THREE.PlaneGeometry(3, 2), new THREE.MeshBasicMaterial({ map: texture }), x, 1.65, z + 0.09);
    face.name = title;
    for (const dx of [-1.25, 1.25]) box(x + dx, 0.5, z, 0.15, 1, 0.2, metal);
    solid(x, z, 3.2, 0.3);
    return draw;
  }
  sign(-5, 17, '公園案内', [
    '北：ホテル・部室',
    '南：ロビー',
    '東：鏡・休憩所',
    '西：お絵かき・ボール・撮影',
    '中央：広場',
    '南東：ステージ・動画再生'
  ]);
  // Face the stage approach, outside the main north-south walkway.
  sign(5, 8.8, '動画スクリーン', [
    'ステージ正面へ進む',
    '動画再生を選択',
    'YouTube / MP4'
  ]);
  const updateMembers = sign(5, 22, '参加者一覧', ['オフライン']);

  // Report layout regressions without changing collision or rendering behavior.
  if (import.meta.env?.DEV) {
    for (const collider of colliders) {
      const overlaps = GARDEN_PATHS.some(({ x, z, width: w, depth: d }) =>
        collider.minX < GARDEN.x + x + w / 2 &&
        collider.maxX > GARDEN.x + x - w / 2 &&
        collider.minZ < GARDEN.z + z + d / 2 &&
        collider.maxZ > GARDEN.z + z - d / 2
      );
      if (overlaps) console.warn('Garden: collider overlaps a path', collider);
    }
  }
  if (import.meta.env?.DEV) {
    for (const conflict of walkwayConflicts(colliders, GARDEN)) console.warn('Garden walkway obstruction', conflict);
    const destinations = [
      { id: 'plaza', x: 0, z: 0 },
      { id: 'hotel', x: HOTEL_SITE.x, z: HOTEL_SITE.z + 3.5 },
      { id: 'clubroom', x: 3, z: -22 },
      { id: 'stage', x: 8.5, z: 16 },
      { id: 'mirror', x: 16, z: 0 },
      { id: 'whiteboard', x: -16, z: 5.8 },
      { id: 'play-lawn', x: -16, z: 12 },
      { id: 'pavilion', x: 15, z: -12 },
      { id: 'photo', x: -16, z: -6 }
    ].map(p => ({ ...p, x: p.x + GARDEN.x, z: p.z + GARDEN.z }));
    const unreachable = unreachableDestinations(colliders, {
      minX: GARDEN.x - GARDEN.half, maxX: GARDEN.x + GARDEN.half,
      minZ: GARDEN.z - GARDEN.north, maxZ: GARDEN.z + GARDEN.half
    }, { x: GARDEN.x, z: GARDEN.z + GARDEN.half - 1 }, destinations);
    if (unreachable.length) console.warn('Garden unreachable destinations', unreachable);
  }
  freezeStatic([group]);
  mergeStaticMeshes([group], new Set());
  // Development-only map overlay; enable with ?garden-layout=1.
  if (import.meta.env?.DEV && new URLSearchParams(location.search).get('garden-layout') === '1') {
    const debug = new THREE.Group();
    debug.name = 'garden-layout-debug';
    const grid = reachabilityGrid(colliders, {
      minX: GARDEN.x - GARDEN.half, maxX: GARDEN.x + GARDEN.half,
      minZ: GARDEN.z - GARDEN.north, maxZ: GARDEN.z + GARDEN.half
    }, { x: GARDEN.x, z: GARDEN.z + GARDEN.half - 1 });
    const cells = new THREE.InstancedMesh(new THREE.PlaneGeometry(grid.step * 0.9, grid.step * 0.9),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.24, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }), grid.visited.length);
    const marker = new THREE.Object3D();
    marker.rotation.x = -Math.PI / 2;
    const colors = [new THREE.Color(0xff4444), new THREE.Color(0x22cc88), new THREE.Color(0x888888)];
    for (let i = 0; i < grid.visited.length; i++) {
      marker.position.set(grid.x0 + (i % grid.width) * grid.step - GARDEN.x, 0.065, grid.z0 + Math.floor(i / grid.width) * grid.step - GARDEN.z);
      marker.updateMatrix();
      cells.setMatrixAt(i, marker.matrix);
      cells.setColorAt(i, colors[grid.blocked[i] ? 2 : grid.visited[i] ? 1 : 0]);
    }
    debug.add(cells);
    group.add(debug);
    const outline = (x, z, w, d, color) => {
      const points = [
        [-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]
      ].map(([dx, dz]) => new THREE.Vector3(x + dx, 0.09, z + dz));
      debug.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color, depthTest: false })));
    };
    for (const path of GARDEN_PATHS) outline(path.x, path.z, path.width + 0.6, path.depth + 0.6, 0x22dd88);
    const conflicts = new Set(walkwayConflicts(colliders, GARDEN).map(hit => hit.box));
    for (const box of colliders) outline((box.minX + box.maxX) / 2 - GARDEN.x, (box.minZ + box.maxZ) / 2 - GARDEN.z,
      box.maxX - box.minX, box.maxZ - box.minZ, conflicts.has(box) ? 0xff3333 : 0xffcc55);
  }
  const updateHotel = createHotelAnimation();
  // Local light pools avoid adding a shadow-casting light for every lamp.
  const lampLights = [];
  for (const x of [-8.5, 8.5]) {
    for (const z of [-9.5, 9.5]) {
      const light = new THREE.PointLight(0xffd6a0, 0, 8, 2);
      light.position.set(x, 2.65, z);
      group.add(light);
      lampLights.push(light);
    }
  }
  const sky = new THREE.Mesh(new THREE.SphereGeometry(110,32,20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { night: { value: 0 }, dusk: { value: 0 } },
    vertexShader: 'varying vec3 direction; void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: `varying vec3 direction; uniform float night; uniform float dusk;
      void main(){
        float h=normalize(direction).y;
        vec3 day=mix(vec3(.72,.84,.94),vec3(.20,.49,.82),smoothstep(0.,.85,h));
        vec3 evening=mix(vec3(.95,.48,.23),vec3(.22,.25,.48),smoothstep(0.,.65,h));
        vec3 dark=mix(vec3(.09,.13,.22),vec3(.012,.025,.075),smoothstep(0.,.85,h));
        gl_FragColor=vec4(mix(mix(day,evening,dusk),dark,night),1.);
        #include <colorspace_fragment>
      }`
  }));
  sky.position.set(0,0,-9);
  sky.renderOrder=-100;
  group.add(sky);
  const starPositions=[];
  let starSeed=812;
  const starRandom=()=>((starSeed=(Math.imul(starSeed,1664525)+1013904223)>>>0)/4294967296);
  for(let i=0;i<650;i++){
    const y=.12+starRandom()*.88, angle=starRandom()*Math.PI*2, radius=Math.sqrt(1-y*y);
    starPositions.push(100*radius*Math.cos(angle),100*y,100*radius*Math.sin(angle)-9);
  }
  const starGeometry=new THREE.BufferGeometry();
  starGeometry.setAttribute('position',new THREE.Float32BufferAttribute(starPositions,3));
  const stars=new THREE.Points(starGeometry,new THREE.PointsMaterial({color:0xe0e9ff,size:.17,transparent:true,opacity:0,depthWrite:false}));
  group.add(stars);
  const dayTint = new THREE.Color(0xffffff);
  const nightTint = new THREE.Color(0x657da6);
  const surfaceColors = [grass, stone, wood].map(mat => ({ mat, base: mat.color.clone() }));
  const tint = new THREE.Color();
  let lastNight = -1;
  const updateJets = createFountainJets(group, { x: fountainX, z: fountainZ });
  const transform = new THREE.Object3D();
  const ripples = [];
  addFountainWater(group, fountainX, 0.39, fountainZ, 1.45);
  const splashCount = 48;
  let activeSplashes = splashCount;
  const splashes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.018, 5, 4), new THREE.MeshPhysicalMaterial({ color: 0xd9f3ff, roughness: .15, clearcoat: 1, transparent: true, opacity: 0.65, depthWrite: false }), splashCount);
  splashes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  splashes.frustumCulled = false;
  group.add(splashes);
  const mistCanvas = document.createElement('canvas');
  mistCanvas.width = mistCanvas.height = 64;
  const mistContext = mistCanvas.getContext('2d');
  const gradient = mistContext.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,0.6)');
  gradient.addColorStop(.45, 'rgba(255,255,255,0.22)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  mistContext.fillStyle = gradient;
  mistContext.fillRect(0, 0, 64, 64);
  const mistMap = new THREE.CanvasTexture(mistCanvas);
  const mistPositions = new Float32Array(64 * 3);
  const mistGeometry = new THREE.BufferGeometry();
  mistGeometry.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3).setUsage(THREE.DynamicDrawUsage));
  const mist = new THREE.Points(mistGeometry, new THREE.PointsMaterial({
    map: mistMap, color: 0xe8f3f5, size: .12, transparent: true, opacity: .22, depthWrite: false
  }));
  mist.frustumCulled = false;
  group.add(mist);
  const fountainWorld = new THREE.Vector3();
  const cameraWorld = new THREE.Vector3();
  let mistCount = 64;
  splashes.onBeforeRender = (_renderer, _scene, camera) => {
    fountainWorld.set(fountainX, 0, fountainZ);
    group.localToWorld(fountainWorld);
    camera.getWorldPosition(cameraWorld);
    const distance = fountainWorld.distanceTo(cameraWorld);
    activeSplashes = distance > 40 ? 8 : distance > 22 ? 16 : distance > 12 ? 32 : splashCount;
    mistCount = distance > 22 ? 0 : distance > 12 ? 24 : 64;
  };
  for (let i = 0; i < 8; i++) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.94, 1, 32),
      new THREE.MeshBasicMaterial({ color: 0xc5e9f4, transparent: true, opacity: 0.3, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    const angle = i * Math.PI / 4;
    ring.position.set(fountainX + Math.cos(angle) * 1.3, 0.394 + i * 0.0002, fountainZ + Math.sin(angle) * 1.3);
    group.add(ring);
    ripples.push(ring);
  }
  let elapsed = 0;
  function update(dt) {
    if (!gardenGroup.visible) return;
    elapsed += Math.min(dt, 0.1);
    const now = new Date();
    const hour = now.getHours() + now.getMinutes() / 60;
    const night = Math.max(1 - THREE.MathUtils.smoothstep(hour, 5, 7), THREE.MathUtils.smoothstep(hour, 17, 19));
    updateHotel(dt, night);
    const dusk = Math.max(1-Math.abs(hour-6),1-Math.abs(hour-18),0);
    sky.material.uniforms.night.value=night;
    sky.material.uniforms.dusk.value=dusk;
    stars.material.opacity=night*.85;
    stars.visible=night>.02;
    if (Math.abs(night - lastNight) > 0.001) {
      lastNight = night;
      glow.emissiveIntensity = 0.08 + night * 0.92;
      for (const light of lampLights) light.intensity = night * 10;
      tint.copy(dayTint).lerp(nightTint, night * 0.65);
      for (const { mat, base } of surfaceColors) mat.color.copy(base).multiply(tint);
    }
    updateJets(dt);
    splashes.count = activeSplashes;
    for (let i = 0; i < activeSplashes; i++) {
      const phase = (elapsed * 2.1 + i / splashCount) % 1;
      const jetAngle = (i % 8) * Math.PI / 4;
      const angle = i * 2.399963;
      const distance = phase * (0.045 + (i % 5) * 0.018);
      transform.position.set(
        fountainX + Math.cos(jetAngle) * 1.3 + Math.cos(angle) * distance,
        0.394 + (0.32 + (i % 7) * 0.07) * phase * (1 - phase),
        fountainZ + Math.sin(jetAngle) * 1.3 + Math.sin(angle) * distance
      );
      transform.scale.setScalar(1 - phase * 0.8);
      transform.updateMatrix();
      splashes.setMatrixAt(i, transform.matrix);
    }
    transform.scale.setScalar(1);
    splashes.instanceMatrix.needsUpdate = true;
    mistGeometry.setDrawRange(0, mistCount);
    for (let i = 0; i < mistCount; i++) {
      const phase = (elapsed * (.65 + (i % 5) * .09) + i * .618034) % 1;
      const jetAngle = (i % 8) * Math.PI / 4;
      const angle = i * 2.399963;
      const drift = phase * .14;
      mistPositions[i * 3] = fountainX + Math.cos(jetAngle) * 1.3 + Math.cos(angle) * drift;
      mistPositions[i * 3 + 1] = .4 + phase * .25;
      mistPositions[i * 3 + 2] = fountainZ + Math.sin(jetAngle) * 1.3 + Math.sin(angle) * drift;
    }
    mistGeometry.attributes.position.needsUpdate = true;
    for (let i = 0; i < ripples.length; i++) {
      const phase = (elapsed * 0.8 + i / ripples.length) % 1;
      ripples[i].scale.setScalar(0.025 + phase * 0.11);
      ripples[i].material.opacity = (1 - phase) * 0.22;
    }
  }
  update(0);
  return { colliders, seats, update, boardTexture, screen, updateMembers };
}
