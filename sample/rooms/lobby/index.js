import * as THREE from 'three';
import { freezeStatic, mergeStaticMeshes } from 'metaroom/static-batch.js';
import { HOTEL_ENTRANCE } from './doorway.js';
import { DOOR_OPENING, wallSpans } from '../doorway.js';

function canvasTexture(paint, repeat = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  paint(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  return texture;
}

export function createLobby(room, half, ceiling) {
  const group = new THREE.Group();
  room.add(group);
  const material = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...options });
  const walnut = material(0x73503b);
  const dark = material(0x312721);
  const bronze = material(0xc6a36a, { metalness: 0.72, roughness: 0.34 });
  const cream = material(0xe8e0ce);
  const fabric = material(0x344c46);
  const lamp = material(0xfce1b2, { emissive: 0xffbc73, emissiveIntensity: 0.7 });
  const stone = canvasTexture((ctx) => {
    ctx.fillStyle = '#cfc9b9';
    ctx.fillRect(0, 0, 512, 512);
    for (let n = 0; n < 36; n++) {
      ctx.strokeStyle = n % 3 ? '#a8a39728' : '#f8f3df70';
      ctx.lineWidth = 1 + n % 4;
      ctx.beginPath();
      const y = (n * 101) % 512;
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(130, y - 30, 340, y + 60, 512, y + 17);
      ctx.stroke();
    }
    ctx.strokeStyle = '#8b8172';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, 512, 512);
  }, 8);
  const colliders = [];
  const seats = [];
  // 影の光源は天井より上にあるため、頭より高い物（天井・壁・照明）が影を作ると、部屋全体が陰になる。
  // 影を作らない素材（shaders プラグインが userData.castShadow を見る）に替える
  const OVERHEAD = 2.2;
  const shadowless = new Map();
  function overhead(mat) {
    if (!shadowless.has(mat)) {
      const copy = mat.clone();
      copy.userData.castShadow = false;
      shadowless.set(mat, copy);
    }
    return shadowless.get(mat);
  }
  function box(x, y, z, w, h, d, mat, solid = false, top = false) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), y + h / 2 > OVERHEAD ? overhead(mat) : mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    if (solid) colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, ...(top ? { topY: y + h / 2 } : {}) });
    return mesh;
  }
  box(0, -0.035, 0, half * 2, 0.07, half * 2, material(0xffffff, { map: stone }));
  box(0, ceiling + 0.05, 0, half * 2, 0.10, half * 2, cream);
  for (const s of [-1, 1]) {
    box(s * (half + 0.04), ceiling / 2, 0, 0.08, ceiling, half * 2, cream);
    if (s === 1) box(0, ceiling / 2, s * (half + 0.04), half * 2, ceiling, 0.08, cream);
    for (const y of [0.09, 0.92, 2.65]) {
      box(s * (half - 0.045), y, 0, 0.09, 0.10, half * 2, dark);
      if (s === 1) box(0, y, s * (half - 0.045), half * 2, 0.10, 0.09, dark);
    }
    box(s * (half - 0.045), 0.48, 0, 0.075, 0.82, half * 2, walnut);
    if (s === 1) box(0, 0.48, s * (half - 0.045), half * 2, 0.82, 0.075, walnut);
  }
  // A real opening through every wall layer, including the wainscot and trims.
  const { x: entryX } = HOTEL_ENTRANCE;
  const { width, height } = DOOR_OPENING;
  for (const [left, right] of wallSpans(-half, half, entryX, width)) {
    const x = (left + right) / 2;
    const w = right - left;
    box(x, ceiling / 2, -half - 0.04, w, ceiling, 0.08, cream);
    box(x, 0.48, -half + 0.045, w, 0.82, 0.075, walnut);
    for (const y of [0.09, 0.92, 2.65]) box(x, y, -half + 0.045, w, 0.10, 0.09, dark);
  }
  box(entryX, (height + ceiling) / 2, -half - 0.04, width, ceiling - height, 0.08, cream);
  box(entryX, 2.65, -half + 0.045, width, 0.10, 0.09, dark);
  // A short, dark vestibule makes the entrance look like a real passage.
  const corridorDepth = 1.8;
  const corridorZ = -half - corridorDepth / 2;
  box(entryX, -0.035, corridorZ, width, 0.07, corridorDepth, dark);
  box(entryX, ceiling + 0.05, corridorZ, width, 0.10, corridorDepth, dark);
  for (const side of [-1, 1]) {
    const x = entryX + side * (width / 2 + 0.05);
    box(x, ceiling / 2, corridorZ, 0.10, ceiling, corridorDepth, cream);
    box(x - side * 0.07, 0.44, corridorZ, 0.06, 0.88, corridorDepth, walnut);
  }
  box(entryX, ceiling / 2, -half - corridorDepth, width + 0.2, ceiling, 0.10, material(0x100c0b));
  for (const x of [-3.65, -1.25, 1.25, 3.65]) {
    box(x, 1.4, 3.90, 0.12, 2.78, 0.18, dark);
    box(x, 2.58, 3.76, 0.22, 0.12, 0.24, bronze);
  }
  // Inlaid rug and central chandelier.
  const rug = material(0xffffff, { map: canvasTexture((ctx) => {
    ctx.fillStyle = '#792b36'; ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#c6a36a'; ctx.lineWidth = 5;
    for (const margin of [16, 29, 47]) ctx.strokeRect(margin, margin, 512 - margin * 2, 512 - margin * 2);
    for (let n = 0; n < 5; n++) {
      const y = 70 + n * 90;
      ctx.beginPath(); ctx.moveTo(256, y - 30); ctx.lineTo(306, y); ctx.lineTo(256, y + 30); ctx.lineTo(206, y); ctx.closePath(); ctx.stroke();
    }
  }) });
  box(0, 0.012, 0, 2.45, 0.018, 6.8, rug);
  box(0, 2.65, 0, 1.7, 0.08, 1.7, dark);
  box(0, 2.47, 0, 0.06, 0.28, 0.06, bronze);
  for (const x of [-0.53, 0.53]) for (const z of [-0.53, 0.53]) {
    box(x, 2.35, z, 0.06, 0.25, 0.06, bronze);
    box(x, 2.24, z, 0.24, 0.17, 0.24, lamp);
  }
  const centreLight = new THREE.PointLight(0xffddaf, 13, 12, 2);
  centreLight.position.set(0, 2.18, 0);
  group.add(centreLight);
  // Reception counter and a seat, at the original sample interaction coordinates.
  box(1.50, 0.40, -1.50, 1.65, 0.80, 0.78, walnut, true, true);
  box(1.50, 0.83, -1.50, 1.78, 0.08, 0.9, dark);
  for (const x of [0.85, 1.50, 2.15]) box(x, 0.40, -1.08, 0.045, 0.59, 0.04, bronze);
  box(1.15, 0.91, -1.50, 0.38, 0.055, 0.28, cream);
  box(1.97, 0.91, -1.52, 0.19, 0.10, 0.19, bronze);
  const seat = { x: 1.5, wz: -0.72, seatY: 0.45, faceYaw: Math.PI };
  seats.push(seat);
  box(seat.x, 0.42, seat.wz, 0.48, 0.12, 0.48, fabric);
  box(seat.x, 0.73, seat.wz + 0.22, 0.48, 0.58, 0.09, walnut);
  for (const dx of [-0.19, 0.19]) for (const dz of [-0.19, 0.19])
    box(seat.x + dx, 0.20, seat.wz + dz, 0.045, 0.4, 0.045, dark);
  // Lounge bench along the left wall, clear of the garden portal.
  box(-3.26, 0.28, 0.80, 1.0, 0.56, 2.65, walnut, true);
  box(-3.22, 0.54, 0.80, 0.89, 0.17, 2.52, fabric);
  box(-3.68, 0.88, 0.80, 0.18, 0.70, 2.65, fabric);
  for (const z of [-0.47, 2.07]) box(-3.22, 0.76, z, 0.95, 0.36, 0.13, walnut);
  for (const z of [0.18, 1.36]) {
    box(-3.22, 0.65, z, 0.36, 0.18, 0.38, cream);
    seats.push({ x: -3.17, wz: z, seatY: 0.61, faceYaw: Math.PI / 2 });
  }
  box(-2.0, 0.20, 1.5, 0.68, 0.40, 0.68, walnut, true, true);
  box(-2.0, 0.44, 1.5, 0.80, 0.08, 0.80, dark);
  box(-2.0, 0.51, 1.5, 0.29, 0.06, 0.22, cream);
  // Quiet framed landscape, rather than destination billboards.
  const art = material(0xffffff, { map: canvasTexture((ctx) => {
    const sky = ctx.createLinearGradient(0, 0, 0, 512);
    sky.addColorStop(0, '#8b9a98');
    sky.addColorStop(0.55, '#d8bba1');
    sky.addColorStop(1, '#4a5c58');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 512, 512);
    for (let layer = 0; layer < 3; layer++) {
      ctx.fillStyle = ['#83918c', '#657970', '#354d47'][layer];
      ctx.beginPath();
      ctx.moveTo(0, 512);
      for (let x = 0; x <= 512; x += 16) ctx.lineTo(x,
        180 + 65 * layer + 40 * Math.sin(x * 0.012 + layer * 2) + 24 * Math.cos(x * 0.029));
      ctx.lineTo(512, 512);
      ctx.closePath();
      ctx.fill();
    }
  }) });
  box(0, 1.82, -3.89, 2.12, 1.31, 0.08, walnut);
  box(0, 1.82, -3.83, 1.94, 1.13, 0.035, cream);
  box(0, 1.82, -3.79, 1.81, 1.00, 0.03, art);
  for (const x of [-1.2, 1.2]) {
    box(x, 1.8, 3.84, 0.22, 0.60, 0.15, bronze);
    box(x, 1.85, 3.75, 0.13, 0.34, 0.16, lamp);
  }
  // Night windows in brass frames, curtains and the original lamp corner remain accessible.
  for (const x of [-2.2, 2.2]) {
    box(x, 1.65, 3.89, 1.65, 1.43, 0.10, walnut);
    box(x, 1.65, 3.81, 1.48, 1.27, 0.04, material(0x1e3945, { emissive: 0x315568, emissiveIntensity: 0.38 }));
    box(x, 1.65, 3.76, 0.045, 1.27, 0.04, bronze);
    box(x, 1.65, 3.76, 1.48, 0.045, 0.04, bronze);
  }
  // 動かないため、素材ごとにまとめて描画の回数を減らす
  freezeStatic([group]);
  mergeStaticMeshes([group], new Set());
  return { colliders, seats };
}
