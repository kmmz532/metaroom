import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { freezeStatic, mergeStaticMeshes } from 'metaroom/static-batch.js';
import { createDoor, createPalette } from '../../../extrapack/src/rooms/night-hotel/index.js';
import { destinationPicture, hotelDoor } from '../../world-door.js';
import { HOTEL_ENTRANCE, VESTIBULE } from './doorway.js';
import { DOOR_OPENING, wallSpans } from '../../../extrapack/src/rooms/shared/doorway.js';
import { createHotelChandelier } from '../../../extrapack/src/rooms/shared/chandelier.js';
import {
  LOBBY_FLOOR_Y, MEZZANINE, MEZZANINE_POLYGON, MEZZANINE_RAIL_PATH,
  STAIR, TOP_LANDING, secondFloorColliders
} from './second-floor.js';
import { createLStairs, createRailing } from 'metaroom/plugins/stairs';
import { surface } from 'metaroom/surfaces.js';

function canvasTexture(paint, repeat = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  paint(canvas.getContext('2d', { willReadFrequently: true }));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  return texture;
}

export function createLobby(room, half, ceiling) {
  const group = new THREE.Group();
  room.add(group);
  // Camera-cutaway surfaces are separate from the merged static room mesh.
  const wallRoot = new THREE.Group();
  wallRoot.name = 'sample-lobby-camera-cutaway-walls';
  const roofRoot = new THREE.Group();
  roofRoot.name = 'sample-lobby-camera-cutaway-roof';
  room.add(wallRoot, roofRoot);
  const cameraCutaways = [];
  const material = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...options });

  // 描き込みテクスチャ（木目・絨毯・漆喰・本の背）。乱数は種固定で毎回同じ絵にする
  const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function woodTexture(base, streak, light, seed = 7) {
    return canvasTexture((ctx) => {
      const rnd = seeded(seed);
      ctx.fillStyle = base; ctx.fillRect(0, 0, 512, 512);
      for (let plank = 0; plank < 4; plank++) {
        const y0 = plank * 128;
        ctx.fillStyle = plank % 2 ? '#00000014' : '#ffffff10';
        ctx.fillRect(0, y0, 512, 128);
        for (let n = 0; n < 46; n++) {
          ctx.strokeStyle = n % 3 ? streak : light;
          ctx.globalAlpha = 0.12 + rnd() * 0.3;
          ctx.lineWidth = 0.6 + rnd() * 2.2;
          const y = y0 + rnd() * 128, amp = 2 + rnd() * 7, ph = rnd() * 9;
          ctx.beginPath(); ctx.moveTo(0, y);
          for (let x = 0; x <= 512; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.02 + ph) * amp);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        // 節
        for (let k = 0; k < 2; k++) {
          const kx = rnd() * 512, ky = y0 + 20 + rnd() * 88;
          for (let r = 9; r > 1; r -= 2) {
            ctx.strokeStyle = streak; ctx.globalAlpha = 0.35;
            ctx.beginPath(); ctx.ellipse(kx, ky, r * 1.7, r, 0, 0, Math.PI * 2); ctx.stroke();
          }
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#00000055'; ctx.fillRect(0, y0, 512, 3);
        ctx.fillRect((plank * 197) % 512, y0, 3, 128);
      }
    });
  }
  // 階段ランナー用。u はランナー幅、v は模様1周期分で、上下端で
  // 模様がつながる。段ごとの縁取りマットにはせず、経路に沿って流す。
  const runnerTexture = () => canvasTexture((ctx) => {
    const rnd = seeded(31);
    ctx.fillStyle = '#6e2733'; ctx.fillRect(0, 0, 512, 512);
    for (let n = 0; n < 9000; n++) {
      ctx.fillStyle = rnd() > 0.5 ? '#7d3140' : '#5d1f2a';
      ctx.fillRect(rnd() * 512, rnd() * 512, 2, 2);
    }
    // 両端の金縁（幅方向の縁に沿って連続する）
    ctx.strokeStyle = '#c6a36a';
    ctx.lineWidth = 7;
    for (const x of [30, 482]) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke(); }
    ctx.lineWidth = 2.5;
    for (const x of [54, 458]) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke(); }
    // 菱模様は周期の境目でもつながるよう上下端に半分ずつ描く
    const diamond = (cy) => {
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(256, cy - 86); ctx.lineTo(330, cy); ctx.lineTo(256, cy + 86); ctx.lineTo(182, cy);
      ctx.closePath(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(256, cy - 44); ctx.lineTo(294, cy); ctx.lineTo(256, cy + 44); ctx.lineTo(218, cy);
      ctx.closePath(); ctx.stroke();
      ctx.fillStyle = '#c6a36a';
      ctx.beginPath(); ctx.arc(256, cy, 10, 0, Math.PI * 2); ctx.fill();
    };
    diamond(256); diamond(0); diamond(512);
  });
  const plasterTexture = () => canvasTexture((ctx) => {
    const rnd = seeded(53);
    ctx.fillStyle = '#e8e0ce'; ctx.fillRect(0, 0, 512, 512);
    for (let n = 0; n < 2600; n++) {
      ctx.fillStyle = rnd() > 0.5 ? '#ded2ba' : '#f2ead8';
      ctx.globalAlpha = 0.25 + rnd() * 0.4;
      ctx.beginPath(); ctx.arc(rnd() * 512, rnd() * 512, 1 + rnd() * 5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 0.08; ctx.strokeStyle = '#8b8172';
    for (let n = 0; n < 14; n++) {
      ctx.beginPath();
      const y = rnd() * 512; ctx.moveTo(0, y);
      ctx.bezierCurveTo(170, y + 24 - rnd() * 48, 340, y - 24 + rnd() * 48, 512, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }, 3);
  const spineCache = new Map();
  function spineMaterial(color) {
    if (!spineCache.has(color)) {
      const hex = `#${color.toString(16).padStart(6, '0')}`;
      spineCache.set(color, material(0xffffff, { map: canvasTexture((ctx) => {
        ctx.fillStyle = hex; ctx.fillRect(0, 0, 512, 512);
        ctx.fillStyle = '#00000030'; ctx.fillRect(0, 0, 46, 512); ctx.fillRect(466, 0, 46, 512);
        ctx.strokeStyle = '#c6a36a'; ctx.lineWidth = 7;
        for (const y of [70, 110, 402, 442]) { ctx.beginPath(); ctx.moveTo(60, y); ctx.lineTo(452, y); ctx.stroke(); }
        ctx.fillStyle = '#e8e0ce';
        for (let n = 0; n < 4; n++) ctx.fillRect(150 + (n % 2) * 30, 170 + n * 46, 212 - (n % 2) * 60, 17);
      }) }));
    }
    return spineCache.get(color);
  }
  const walnut = material(0xffffff, { map: woodTexture('#73503b', '#4e3421', '#9a7350', 7) });
  const dark = material(0xffffff, { map: woodTexture('#312721', '#1c1410', '#57463a', 13) });
  const bronze = material(0xc6a36a, { metalness: 0.72, roughness: 0.34 });
  const cream = material(0xffffff, { map: plasterTexture() });
  // 階段と2階床は庭・ホテルと共通の木目質感（surfaces.js）。UVは
  // 実寸（メートル）で渡るため、タイル寸法の逆数を repeat に入れる。
  // 質感テクスチャは他部屋と共有されるので、複製してから repeat を変える。
  const woodSurface = (color, roughness = 0.62) => {
    const mat = surface(material(color, { roughness }), 'wood');
    mat.normalScale.set(0.55, 0.55);
    const { tile } = mat.userData.surface;
    for (const key of ['map', 'normalMap']) {
      const source = mat[key];
      const clone = source.clone();
      clone.repeat.set(1 / tile[0], 1 / tile[1]);
      clone.needsUpdate = true;
      // 描画は遅延実行される。描き終わったら複製側も更新する
      source.userData.ready?.then(() => { clone.needsUpdate = true; });
      mat[key] = clone;
    }
    return mat;
  };
  const floorWood = woodSurface(0x8a6845, 0.55); // 踏み面・踊り場・2階床
  const stairBody = woodSurface(0x77543a); // 蹴上げ・側面
  const stairTrim = woodSurface(0x4a3423); // 側面の枠・笠木
  const runnerMat = material(0xffffff, { map: runnerTexture(), roughness: 0.98 });
  runnerMat.map.repeat.set(1, 1 / 0.78); // 模様1周期=0.78m（vは経路距離）
  const fabric = material(0x344c46);
  const curtain = material(0x6d2c32, { roughness: 0.95 });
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
  function add(geometry, x, y, z, mat, top = y, parent = group) {
    const mesh = new THREE.Mesh(geometry, top > OVERHEAD ? overhead(mat) : mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  function box(x, y, z, w, h, d, mat, solid = false, top = false, parent = group) {
    const mesh = add(new THREE.BoxGeometry(w, h, d), x, y, z, mat, y + h / 2, parent);
    if (solid) colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, ...(top ? { topY: y + h / 2 } : {}) });
    return mesh;
  }
  const soft = (x, y, z, w, h, d, mat, radius = 0.04) => add(new RoundedBoxGeometry(w, h, d, 3, radius), x, y, z, mat, y + h / 2);
  const rod = (x, y, z, top, bottom, h, mat, segments = 16, parent = group) =>
    add(new THREE.CylinderGeometry(top, bottom, h, segments), x, y, z, mat, y + h / 2, parent);
  // A wooden frame around an opening or picture facing Z.
  function frame(x, y, z, w, h, bar, depth, mat, parent = group) {
    for (const s of [-1, 1]) {
      box(x + s * (w + bar) / 2, y, z, bar, h + 2 * bar, depth, mat, false, false, parent);
      box(x, y + s * (h + bar) / 2, z, w, bar, depth, mat, false, false, parent);
    }
  }
  // Raised panels along a wainscot: centred at (x, z), running along X or Z.
  function panels(x, z, length, alongX, parent = group) {
    const count = Math.max(1, Math.round(length / 0.8)), step = length / count;
    for (let i = 0; i < count && length > 0.4; i++) {
      const t = (i + 0.5) * step - length / 2;
      if (alongX) box(x + t, 0.5, z, step - 0.16, 0.56, 0.03, walnut, false, false, parent);
      else box(x, 0.5, z + t, 0.03, 0.56, step - 0.16, walnut, false, false, parent);
    }
  }
  function cutawayWall(bounds, x, y, z, w, h, d, mat = cream, keepLower = true) {
    const object = new THREE.Group();
    object.name = 'sample-lobby-wall-cutaway';
    wallRoot.add(object);
    let lower = null;
    if (keepLower) {
      lower = new THREE.Group();
      lower.name = 'sample-lobby-wall-lower';
      lower.visible = false;
      wallRoot.add(lower);
      box(x, 0.14, z, w, 0.28, d, mat, false, false, lower);
    }
    cameraCutaways.push({ object, lower, bounds });
    return object;
  }
  // A closed book with its pages showing.
  function book(x, y, z, w, d, cover) {
    box(x, y + 0.004, z, w, 0.008, d, cover);
    box(x - 0.004, y + 0.02, z, w - 0.02, 0.024, d - 0.016, cream);
    box(x, y + 0.036, z, w, 0.008, d, cover);
    box(x + w / 2 - 0.004, y + 0.02, z, 0.008, 0.04, d, cover);
  }
  box(0, -0.035, 0, half * 2, 0.07, half * 2, material(0xffffff, { map: stone }));
  box(0, ceiling + 0.05, 0, half * 2, 0.10, half * 2, cream, false, false, roofRoot);
  let northWall = null;
  for (const s of [-1, 1]) {
    const wall = cutawayWall({
      min: { x: s > 0 ? half - 0.105 : -half - 0.08, y: 0, z: -half },
      max: { x: s > 0 ? half + 0.08 : -half + 0.105, y: ceiling, z: half }
    }, s * (half + 0.04), ceiling / 2, 0, 0.08, ceiling, half * 2);
    box(s * (half + 0.04), ceiling / 2, 0, 0.08, ceiling, half * 2, cream, false, false, wall);
    for (const y of [0.09, 0.92, ceiling - 0.05]) {
      box(s * (half - 0.045), y, 0, 0.09, 0.10, half * 2, dark, false, false, wall);
    }
    box(s * (half - 0.045), 0.48, 0, 0.075, 0.82, half * 2, walnut, false, false, wall);
    panels(s * (half - 0.09), 0, half * 2 - 0.2, false, wall);
    if (s === 1) {
      northWall = cutawayWall({
        min: { x: -half, y: 0, z: half - 0.105 },
        max: { x: half, y: ceiling, z: half + 0.08 }
      }, 0, ceiling / 2, half + 0.04, half * 2, ceiling, 0.08);
      box(0, ceiling / 2, s * (half + 0.04), half * 2, ceiling, 0.08, cream, false, false, northWall);
      for (const y of [0.09, 0.92, ceiling - 0.05]) {
        box(0, y, s * (half - 0.045), half * 2, 0.10, 0.09, dark, false, false, northWall);
      }
      box(0, 0.48, s * (half - 0.045), half * 2, 0.82, 0.075, walnut, false, false, northWall);
      panels(0, s * (half - 0.09), half * 2 - 0.2, true, northWall);
    }
  }
  // A real opening through every wall layer, including the wainscot and trims.
  const { x: entryX } = HOTEL_ENTRANCE;
  const { width, height } = DOOR_OPENING;
  for (const [left, right] of wallSpans(-half, half, entryX, width)) {
    const x = (left + right) / 2;
    const w = right - left;
    const wall = cutawayWall({
      min: { x: left, y: 0, z: -half - 0.08 },
      max: { x: right, y: ceiling, z: -half + 0.105 }
    }, x, ceiling / 2, -half - 0.04, w, ceiling, 0.08);
    box(x, ceiling / 2, -half - 0.04, w, ceiling, 0.08, cream, false, false, wall);
    box(x, 0.48, -half + 0.045, w, 0.82, 0.075, walnut, false, false, wall);
    panels(x, -half + 0.09, w - 0.2, true, wall);
    for (const y of [0.09, 0.92, ceiling - 0.05]) box(x, y, -half + 0.045, w, 0.10, 0.09, dark, false, false, wall);
  }
  const southHeader = cutawayWall({
    min: { x: entryX - width / 2, y: height, z: -half - 0.08 },
    max: { x: entryX + width / 2, y: ceiling, z: -half + 0.105 }
  }, entryX, (height + ceiling) / 2, -half - 0.04, width, ceiling - height, 0.08, cream, false);
  box(entryX, (height + ceiling) / 2, -half - 0.04, width, ceiling - height, 0.08, cream, false, false, southHeader);
  box(entryX, ceiling - 0.05, -half + 0.045, width, 0.10, 0.09, dark, false, false, southHeader);
  // The casing hides where the wall layers meet the opening.
  for (const side of [-1, 1]) box(entryX + side * (width / 2 + 0.045), height / 2, -half + 0.04, 0.1, height, 0.16, dark);
  box(entryX, height + 0.055, -half + 0.04, width + 0.3, 0.12, 0.2, dark);
  // A short, dark vestibule makes the entrance look like a real passage.
  const corridorDepth = VESTIBULE.depth;
  const corridorZ = -half - corridorDepth / 2;
  // 左右の壁は、部屋の壁の裏から突き当たりの壁の手前までとする
  const sideDepth = corridorDepth - 0.13;
  const sideZ = -half - 0.08 - sideDepth / 2;
  box(entryX, -0.035, corridorZ, width, 0.07, corridorDepth, dark);
  box(entryX, ceiling + 0.05, corridorZ, width, 0.10, corridorDepth, dark);
  for (const side of [-1, 1]) {
    const x = entryX + side * (width / 2 + 0.05);
    box(x, ceiling / 2, sideZ, 0.10, ceiling, sideDepth, cream);
    box(x - side * 0.07, 0.44, corridorZ, 0.06, 0.88, corridorDepth, walnut);
  }
  box(entryX, ceiling / 2, -half - corridorDepth, width + 0.2, ceiling, 0.10, material(0x100c0b));
  // The room reaches to the end of the vestibule, so the wall around the opening is solid.
  const block = (minX, maxX, minZ, maxZ, extent) => colliders.push({ minX, maxX, minZ, maxZ, ...extent });
  const back = -half - corridorDepth;
  for (const [left, right] of wallSpans(-half, half, entryX, width)) block(left, right, back, -half);
  block(entryX - width / 2, entryX + width / 2, back, -half, { minY: height });
  block(entryX - width / 2, entryX + width / 2, back - 0.1, back + 0.05);
  for (const side of [-1, 1]) block(entryX + side * 0.67 - 0.085, entryX + side * 0.67 + 0.085, -half - 0.16, -half + 0.18);
  for (const x of [-3.65, -1.25, 1.25, 3.65]) {
    box(x, ceiling / 2, 3.90, 0.12, ceiling, 0.18, dark, false, false, northWall);
    box(x, 0.12, 3.89, 0.17, 0.24, 0.23, dark, false, false, northWall);
    box(x, 2.6, 3.88, 0.17, 0.06, 0.23, bronze, false, false, northWall);
    box(x, 2.67, 3.87, 0.21, 0.08, 0.26, dark, false, false, northWall);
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
  // Shared fixture used by both the hotel lobby and Golden Hall.
  createHotelChandelier(group, { x: 0, y: 2.42, z: 0, ceiling, scale: 1,
    metalMaterial: bronze, shadeMaterial: lamp });
  // Reception counter and a seat, at the original sample interaction coordinates.
  box(1.50, 0.40, -1.50, 1.65, 0.80, 0.78, walnut, true, true);
  soft(1.50, 0.83, -1.50, 1.78, 0.06, 0.9, dark, 0.02);
  box(1.50, 0.05, -1.50, 1.71, 0.1, 0.84, dark);
  for (const x of [0.97, 1.50, 2.03]) {
    // Both long sides carry framed panels.
    for (const side of [-1, 1]) {
      box(x, 0.44, -1.50 + side * 0.395, 0.42, 0.54, 0.02, walnut);
      frame(x, 0.44, -1.50 + side * 0.395, 0.42, 0.54, 0.015, 0.03, bronze);
    }
  }
  // The guest book and a brass desk bell.
  book(1.15, 0.86, -1.50, 0.36, 0.26, material(0x6d2c32));
  rod(1.97, 0.87, -1.52, 0.07, 0.075, 0.02, dark, 24);
  add(new THREE.SphereGeometry(0.06, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), 1.97, 0.885, -1.52, bronze);
  rod(1.97, 0.955, -1.52, 0.009, 0.009, 0.03, bronze, 10);
  const seat = { x: 1.5, wz: -0.72, seatY: 0.45, faceYaw: Math.PI };
  seats.push(seat);
  box(seat.x, 0.385, seat.wz, 0.46, 0.06, 0.46, walnut);
  soft(seat.x, 0.44, seat.wz - 0.01, 0.47, 0.08, 0.45, fabric, 0.03);
  for (const dx of [-0.2, 0.2]) {
    box(seat.x + dx, 0.18, seat.wz - 0.2, 0.045, 0.36, 0.045, dark);
    // The rear legs continue up as the uprights of the backrest.
    box(seat.x + dx, 0.51, seat.wz + 0.22, 0.045, 1.02, 0.045, dark);
    box(seat.x + dx, 0.2, seat.wz, 0.025, 0.03, 0.4, dark);
  }
  box(seat.x, 0.97, seat.wz + 0.22, 0.38, 0.09, 0.035, walnut);
  box(seat.x, 0.58, seat.wz + 0.22, 0.38, 0.05, 0.035, walnut);
  soft(seat.x, 0.765, seat.wz + 0.21, 0.36, 0.33, 0.05, fabric, 0.02);
  // Lounge bench along the left wall, clear of the garden portal.
  box(-3.26, 0.195, 0.80, 1.0, 0.39, 2.65, walnut, true);
  box(-3.26, 0.04, 0.80, 1.02, 0.08, 2.67, dark);
  for (const z of [0.18, 1.42]) {
    soft(-3.2, 0.42, z, 0.86, 0.13, 1.22, fabric, 0.045);
    soft(-3.6, 0.73, z, 0.17, 0.58, 1.22, fabric, 0.06).rotation.z = 0.1;
  }
  box(-3.735, 0.68, 0.80, 0.06, 0.58, 2.65, walnut);
  for (const z of [-0.485, 2.085]) {
    // 台と背板の面からわずかに出し、同じ面で重ならないようにする
    box(-3.258, 0.52, z + Math.sign(z - 0.8) * 0.003, 1.004, 0.26, 0.08, walnut);
    soft(-3.26, 0.66, z, 1.02, 0.07, 0.13, walnut, 0.025);
  }
  for (const z of [0.18, 1.36]) {
    seats.push({ x: -3.17, wz: z, seatY: 0.455, faceYaw: Math.PI / 2 });
  }
  // Low table: the collider is its full outline, the frame is open.
  colliders.push({ minX: -2.0, maxX: -1.32, minZ: 1.16, maxZ: 1.84, topY: 0.48 });
  soft(-1.66, 0.455, 1.5, 0.80, 0.05, 0.80, dark, 0.02);
  box(-1.66, 0.40, 1.5, 0.66, 0.06, 0.66, walnut);
  box(-1.66, 0.13, 1.5, 0.64, 0.03, 0.64, walnut);
  for (const dx of [-0.31, 0.31]) for (const dz of [-0.31, 0.31]) box(-1.66 + dx, 0.215, 1.5 + dz, 0.055, 0.43, 0.055, dark);
  book(-1.71, 0.48, 1.5, 0.27, 0.2, material(0x2f4a5a));
  book(-1.69, 0.52, 1.49, 0.22, 0.17, material(0x8a6a3c));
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
  // 絵はドアの東側（受付の上）へ。北壁中央はHOTELドアの正面になる。
  box(1.65, 1.82, -3.96, 1.98, 1.17, 0.07, cream);
  frame(1.65, 1.82, -3.94, 1.94, 1.13, 0.09, 0.12, walnut);
  frame(1.65, 1.82, -3.92, 1.81, 1.00, 0.02, 0.03, bronze);
  box(1.65, 1.82, -3.92, 1.81, 1.00, 0.02, art);
  // Sconces on the two middle posts.
  for (const x of [-1.25, 1.25]) {
    box(x, 1.8, 3.8, 0.09, 0.34, 0.03, bronze, false, false, northWall);
    rod(x, 1.72, 3.73, 0.05, 0.02, 0.05, bronze, 16, northWall);
    box(x, 1.71, 3.77, 0.02, 0.02, 0.08, bronze, false, false, northWall);
    rod(x, 1.83, 3.73, 0.075, 0.05, 0.17, lamp, 20, northWall);
  }
  // Night windows with sills and curtains.
  for (const x of [-2.2, 2.2]) {
    const glass = material(0x1e3945, { emissive: 0x315568, emissiveIntensity: 0.38, roughness: 0.2 });
    box(x, 1.65, 3.95, 1.46, 1.25, 0.06, glass, false, false, northWall);
    frame(x, 1.65, 3.93, 1.46, 1.25, 0.09, 0.14, walnut, northWall);
    box(x, 1.65, 3.91, 0.035, 1.25, 0.04, walnut, false, false, northWall);
    box(x, 1.65, 3.91, 1.46, 0.035, 0.04, walnut, false, false, northWall);
    box(x, 0.97, 3.87, 1.74, 0.045, 0.24, walnut, false, false, northWall);
    // Curtains on a rod, drawn to the sides.
    rod(x, 2.43, 3.8, 0.014, 0.014, 1.86, bronze, 10, northWall).rotation.z = Math.PI / 2;
    for (const side of [-1, 1]) {
      add(new THREE.SphereGeometry(0.028, 12, 8), x + side * 0.93, 2.43, 3.8, bronze, 2.5, northWall);
      box(x + side * 0.88, 2.43, 3.87, 0.02, 0.02, 0.14, bronze, false, false, northWall);
      for (let i = 0; i < 5; i++) rod(x + side * (0.87 - i * 0.052), 1.715, 3.8 + (i % 2) * 0.018, 0.032, 0.036, 1.43, curtain, 10, northWall);
    }
  }
  // ---- 2階（南東で曲がるL字階段＋北側メザニン） ----
  colliders.push(...secondFloorColliders());
  const FY = LOBBY_FLOOR_Y;
  // 階段は標準 stairs プラグインのL字。下6段を東へ、踊り場で北へ曲がって上20段。
  // 上段の東側は壁に付くので手すりは付けず、開口側と下段南側・踊り場南縁に付ける。
  const stairs = createLStairs({
    height: FY, steps: STAIR.steps, lowerSteps: STAIR.lowerSteps,
    tread: STAIR.tread, width: STAIR.width,
    position: [STAIR.entryX, 0, STAIR.laneCenterZ], turn: 'left',
    railing: 'both', upperOuterRail: false,
    runner: true,
    materials: { body: stairBody, tread: floorWood, railTop: walnut, rail: bronze, trim: stairTrim, runner: runnerMat }
  });
  group.add(stairs.group);
  colliders.push(...stairs.colliders);
  // メザニンの床スラブは南東角を45°に面取りした形そのままに押し出す。
  // 上面は階段と共通の木目床、側面は木、下面は暗い層＋梁。
  const slabPrism = (polygon, yBase, height, mat) => {
    const shape = new THREE.Shape();
    polygon.forEach(([x, z], i) => {
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = yBase;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  // 押し出し形状の上面UVはメートル単位（u=x, v=-z）。vの符号を反転して
  // 上踊り場・階段と木目の位相を揃える
  const mezzanineFloor = slabPrism(MEZZANINE_POLYGON, FY - 0.02, 0.03, floorWood);
  {
    const uv = mezzanineFloor.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, -uv.getY(i));
  }
  // 木目床の厚みと側面が重ならないよう、上端を床の下面に合わせる
  slabPrism(MEZZANINE_POLYGON, FY - 0.18, 0.16, stairBody);
  slabPrism(MEZZANINE_POLYGON, FY - 0.26, 0.08, dark);
  // 上踊り場のスラブ（深さ1.16m）
  {
    const w = TOP_LANDING.maxX - TOP_LANDING.minX, d = TOP_LANDING.maxZ - TOP_LANDING.minZ;
    const cx = (TOP_LANDING.minX + TOP_LANDING.maxX) / 2;
    const cz = (TOP_LANDING.minZ + TOP_LANDING.maxZ) / 2;
    box(cx, FY - 0.1, cz, w, 0.16, d, stairBody);
    // 床上面は実寸UV（ワールド座標）でメザニン床と尺度・位相を揃える
    const floorGeo = new THREE.BoxGeometry(w, 0.03, d);
    {
      const pos = floorGeo.attributes.position;
      const nor = floorGeo.attributes.normal;
      const uv = floorGeo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const x = cx + pos.getX(i), y = FY - 0.005 + pos.getY(i), z = cz + pos.getZ(i);
        if (Math.abs(nor.getY(i)) > 0.5) uv.setXY(i, x, z);
        else if (Math.abs(nor.getX(i)) > 0.5) uv.setXY(i, z, y);
        else uv.setXY(i, x, y);
      }
    }
    add(floorGeo, cx, FY - 0.005, cz, floorWood, FY + 0.01);
    box(cx, FY - 0.22, cz, w, 0.08, d, dark);
    // 梁は上段の頭上に来ない北側だけに横へ渡す
    box(cx, FY - 0.31, -3.7, w, 0.1, 0.14, dark);
  }
  // メザニン下面の梁。面取り部では南端を斜めの縁に合わせて短くする。
  for (const bx of [-3.6, -2.8, -2.0, -1.2, -0.4, 0.4, 1.2, 2.0, 2.45]) {
    // HOTELドアの枠上部（高さ約2.46m）とぶつかる梁は抜く
    if (Math.abs(bx - entryX) < width / 2 + 0.2) continue;
    const southZ = bx <= MEZZANINE.chamfer.southEdgeEndX
      ? MEZZANINE.maxZ
      : MEZZANINE.maxZ - (bx - MEZZANINE.chamfer.southEdgeEndX);
    const depth = southZ - MEZZANINE.minZ;
    box(bx, FY - 0.31, MEZZANINE.minZ + depth / 2, 0.14, 0.1, depth, dark);
  }
  // メザニン側の手すりは階段と同じ経路ビルダーで、面取りに沿って
  // 階段上端の親柱から南縁を西へ一続きに。笠木を床縁に敷いて縦棒を座らせる。
  const mezzanineRail = createRailing(
    [{ id: 'lobby-mezzanine-rail', points: MEZZANINE_RAIL_PATH }],
    {
      materials: { railTop: walnut, rail: bronze },
      idPrefix: 'lobby-mezzanine',
      curb: true
    }
  );
  group.add(mezzanineRail.group);
  colliders.push(...mezzanineRail.colliders);
  // 2階のしつらえ: 本棚・読書テーブル・椅子・ラグ・ランプ
  box(-2.6, FY + 0.02, -3.2, 2.6, 0.02, 1.3, rug);
  colliders.push({ minX: -3.9, maxX: -1.7, minZ: -3.95, maxZ: -3.62, minY: FY, topY: FY + 1.9 });
  box(-2.8, FY + 0.95, -3.8, 2.2, 1.9, 0.3, walnut);
  const bookColors = [0x6d2c32, 0x2f4a5a, 0x8a6a3c, 0x344c46, 0x73503b, 0x4a3a5a];
  for (let shelf = 0; shelf < 4; shelf++) {
    const y = FY + 0.28 + shelf * 0.44;
    box(-2.8, y - 0.14, -3.63, 2.05, 0.035, 0.24, dark);
    for (let i = 0; i < 16; i++) {
      if ((i * 7 + shelf * 3) % 11 === 5) continue;
      box(-3.75 + i * 0.125, y, -3.66, 0.085, 0.26 + ((i + shelf) % 3) * 0.03, 0.17,
        spineMaterial(bookColors[(i + shelf * 2) % bookColors.length]));
    }
  }
  // 机は本棚に寄せ、手すりとの間に奥の椅子まで歩ける幅（0.7 m）を残す
  colliders.push({ minX: -3.05, maxX: -2.15, minZ: -3.5, maxZ: -3.16, minY: FY, topY: FY + 0.46 });
  soft(-2.6, FY + 0.44, -3.33, 0.9, 0.05, 0.34, dark, 0.02);
  for (const dx of [-0.38, 0.38]) for (const dz of [-0.12, 0.12]) {
    box(-2.6 + dx, FY + 0.21, -3.33 + dz, 0.05, 0.42, 0.05, dark);
  }
  book(-2.65, FY + 0.47, -3.33, 0.27, 0.2, material(0x6d2c32));
  for (const side of [-1, 1]) {
    const cx = -2.6 + side * 0.78;
    seats.push({ x: cx, wz: -3.28, seatY: FY + 0.45, faceYaw: side < 0 ? Math.PI / 2 : -Math.PI / 2 });
    box(cx, FY + 0.4, -3.28, 0.44, 0.05, 0.44, walnut);
    soft(cx, FY + 0.45, -3.28, 0.45, 0.07, 0.43, fabric, 0.03);
    for (const dx of [-0.18, 0.18]) for (const dz of [-0.18, 0.18]) {
      box(cx + dx, FY + 0.19, -3.28 + dz, 0.04, 0.38, 0.04, dark);
    }
    box(cx + side * 0.21, FY + 0.72, -3.28, 0.04, 0.6, 0.44, walnut);
  }
  rod(0.6, FY + 0.75, -3.7, 0.03, 0.05, 1.5, bronze, 10);
  rod(0.6, FY + 1.58, -3.7, 0.13, 0.2, 0.24, lamp, 20);
  colliders.push({ minX: 0.45, maxX: 0.75, minZ: -3.85, maxZ: -3.55, minY: FY, topY: FY + 1.7 });
  // 上階の窓（北側の壁面に沿って配置）。
  for (const x of [-2.2, 2.2]) {
    const glass = material(0x1e3945, { emissive: 0x315568, emissiveIntensity: 0.38, roughness: 0.2 });
    box(x, FY + 1.55, 3.95, 1.46, 1.25, 0.06, glass, false, false, northWall);
    frame(x, FY + 1.55, 3.93, 1.46, 1.25, 0.09, 0.14, walnut, northWall);
    box(x, FY + 1.55, 3.91, 0.035, 1.25, 0.04, walnut, false, false, northWall);
    box(x, FY + 0.87, 3.87, 1.74, 0.045, 0.24, walnut, false, false, northWall);
  }
  // 動かないため、素材ごとにまとめて描画の回数を減らす
  freezeStatic([group]);
  mergeStaticMeshes([group], new Set());
  // The hotel's door opens into the vestibule, which ends in a view of the hotel.
  const entrance = new THREE.Group();
  entrance.position.set(HOTEL_ENTRANCE.x, 0, HOTEL_ENTRANCE.z);
  group.add(entrance);
  const picture = destinationPicture(1.44, 2.75);
  picture.position.set(0, 1.375, -half - VESTIBULE.depth + 0.06 - HOTEL_ENTRANCE.z);
  entrance.add(picture);
  const hotel = hotelDoor(createDoor(entrance, createPalette(), { label: 'HOTEL' }), picture);
  freezeStatic([entrance]);
  const surfaceAt = (x, z) => (Math.abs(x) < 1.23 && Math.abs(z) < 3.4 ? 'carpet' : 'stone');
  return {
    colliders, seats, surfaceAt, worldDoors: { 'hotel-lobby': hotel },
    cameraCutaway: { parts: cameraCutaways, roof: { object: roofRoot, cameraHeight: 2.7 } }
  };
}
