// 物の質感。明暗の画像に材質の色を掛け、凹凸と粗さを加える。模様は実寸で、どの大きさの物でも同じ縮尺になる。
//
//   surfaceMaterial(kind, { color, ... }): 質感の付いた MeshStandardMaterial を作る。残りの指定は材質へ渡す
//   surfaceMesh(geometry, kind | 材質, { color, ... }): 模様を実寸に合わせたメッシュを作る。geometry の UV を書き換える
//   surfaceColor(material, color): 質感の付いた材質の色を変える
//   surface(material, kind, { gain }): adds the maps and records the tile size in userData.surface
//   surfaceUV(geometry, material): rewrites the UVs for that tile; long parts carry the grain lengthwise
//   slopeUV(geometry, tile): UVs for the flat faces of a pitched roof, with level courses
import * as THREE from 'three';
import { normalMapFrom, proceduralTexture, roughnessMapFrom, seededRandom } from './procedural-texture.js';

const SIZE = 256;
const grey = (value, alpha = 1) => `rgba(${[value, value, value].map(Math.round)},${alpha})`;

// Drawing that continues across the edges, so that a tile has no seam.
function tiled(ctx, x, y, w, h) {
  for (const dx of [0, -SIZE]) for (const dy of [0, -SIZE]) if (x + w + dx > 0 && y + h + dy > 0) ctx.fillRect(x + dx, y + dy, w, h);
}
function speckle(ctx, random, count, w, h, alpha, spread = 110) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = grey(200 + (random() - 0.5) * 2 * spread, alpha);
    tiled(ctx, random() * SIZE, random() * SIZE, w * (0.4 + random()), h * (0.4 + random()));
  }
}
// Soft stains of uneven size.
function mottle(ctx, random, count, radius, alpha) {
  for (let i = 0; i < count; i++) {
    const x = random() * SIZE, y = random() * SIZE, r = radius * (0.4 + random()), shade = random() > 0.5 ? 255 : 90;
    for (const dx of [-SIZE, 0, SIZE]) for (const dy of [-SIZE, 0, SIZE]) {
      if (x + dx + r < 0 || x + dx - r > SIZE || y + dy + r < 0 || y + dy - r > SIZE) continue;
      const spot = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      spot.addColorStop(0, grey(shade, alpha));
      spot.addColorStop(1, grey(shade, 0));
      ctx.fillStyle = spot;
      ctx.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
    }
  }
}
const frame = (ctx, inset, width, color) => {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.strokeRect(inset, inset, SIZE - inset * 2, SIZE - inset * 2);
};

// Rectangles in rows with a joint between them, each of a slightly different shade. shift: brick bond.
function tiles(ctx, random, columns, rows, joint, vary, shift = 0) {
  const w = SIZE / columns, h = SIZE / rows;
  ctx.fillStyle = grey(96);
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const shade = 236 - random() * 255 * vary, x = (column + (row % 2) * shift) * w;
    ctx.fillStyle = grey(shade * 0.88);
    tiled(ctx, x + joint / 2, row * h + joint / 2, w - joint, h - joint);
    ctx.fillStyle = grey(shade);
    tiled(ctx, x + joint, row * h + joint, w - joint * 2, h - joint * 2);
  }
}
function scratches(ctx, random, count) {
  for (let i = 0; i < count; i++) {
    const x = random() * SIZE, y = random() * SIZE, turn = random() * Math.PI, length = 6 + random() * 34;
    ctx.strokeStyle = grey(random() > 0.5 ? 245 : 110, 0.2);
    ctx.lineWidth = 0.4 + random() * 0.6;
    for (const dx of [-SIZE, 0, SIZE]) for (const dy of [-SIZE, 0, SIZE]) {
      ctx.beginPath();
      ctx.moveTo(x + dx, y + dy);
      ctx.lineTo(x + dx + Math.cos(turn) * length, y + dy + Math.sin(turn) * length);
      ctx.stroke();
    }
  }
}
// Shallow strokes of a trowel: short, slightly bent bands with one bright edge.
function trowel(ctx, random, count) {
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = random() * SIZE, y = random() * SIZE, turn = random() * Math.PI * 2, r = 14 + random() * 30, sweep = 0.35 + random() * 0.6, width = 3 + random() * 8;
    for (const [shade, offset, wide, alpha] of [[random() > 0.5 ? 225 : 190, 0, width, 0.06], [245, width / 2, 0.7, 0.07], [130, -width / 2, 0.7, 0.05]]) {
      ctx.strokeStyle = grey(shade, alpha);
      ctx.lineWidth = wide;
      for (const dx of [-SIZE, 0, SIZE]) for (const dy of [-SIZE, 0, SIZE]) {
        if (x + dx + r * 2 < 0 || x + dx - r * 2 > SIZE || y + dy + r * 2 < 0 || y + dy - r * 2 > SIZE) continue;
        ctx.beginPath();
        ctx.arc(x + dx, y + dy, r + offset, turn, turn + sweep);
        ctx.stroke();
      }
    }
  }
}
function pebbles(ctx, random, count, least, most, alpha) {
  for (let i = 0; i < count; i++) {
    const x = random() * SIZE, y = random() * SIZE, r = least + random() * (most - least);
    ctx.fillStyle = grey(80 + random() * 160, alpha);
    for (const dx of [-SIZE, 0, SIZE]) for (const dy of [-SIZE, 0, SIZE]) {
      if (x + dx + r < 0 || x + dx - r > SIZE || y + dy + r < 0 || y + dy - r > SIZE) continue;
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
// An angular stone: a dark edge, a face, and a lighter facet.
function stone(ctx, random, x, y, r) {
  const start = random() * 6, corners = 5 + Math.floor(random() * 3), shade = 120 + random() * 95;
  const reach = Array.from({ length: corners }, () => 0.7 + random() * 0.4);
  for (const dx of [-SIZE, 0, SIZE]) for (const dy of [-SIZE, 0, SIZE]) {
    if (x + dx + r < 0 || x + dx - r > SIZE || y + dy + r < 0 || y + dy - r > SIZE) continue;
    for (const [scale, value, offset] of [[1, 45, 0], [0.86, shade, 0], [0.5, shade + 32, -0.14]]) {
      ctx.fillStyle = grey(value);
      ctx.beginPath();
      reach.forEach((length, i) => {
        const turn = start + (i / corners) * Math.PI * 2;
        ctx.lineTo(x + dx + (Math.cos(turn) * length * scale + offset) * r, y + dy + (Math.sin(turn) * length * scale + offset) * r);
      });
      ctx.fill();
    }
  }
}
function tactile(ctx, random, dot) {
  ctx.fillStyle = grey(205);
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (const [offset, shade] of [[2, 130], [0, 248]]) {
    ctx.fillStyle = grey(shade);
    if (dot) for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) dot(25.6 + x * 51.2 + offset, 25.6 + y * 51.2 + offset);
    else for (let y = 0; y < 4; y++) { ctx.beginPath(); ctx.roundRect(8 + offset, 20 + y * 64 + offset, 240, 24, 10); ctx.fill(); }
  }
  frame(ctx, 0, 3, grey(110));
  speckle(ctx, random, 3000, 2, 2, 0.12);
  mottle(ctx, random, 16, 40, 0.08);
}

// tile: metres covered by one repeat along and across the grain. gain: makes up for the light the map absorbs.
// roughness: [at the dark parts, at the light parts]. color: used when none is given.
// resolution: pixels of the image for each unit of the drawing.
const KINDS = {
  wood: { tile: [1.1, 0.28], color: 0x8a623c, grain: true, gain: 1.75, strength: 1.2, paint(ctx, random) {
    speckle(ctx, random, 900, 150, 2, 0.22);
    for (let i = 0; i < 46; i++) {
      const y = random() * SIZE, bend = (random() - 0.5) * 16;
      ctx.strokeStyle = grey(70, 0.16 + random() * 0.26);
      ctx.lineWidth = 0.6 + random() * 1.8;
      for (const dy of [-SIZE, 0, SIZE]) {
        ctx.beginPath();
        ctx.moveTo(0, y + dy);
        ctx.bezierCurveTo(85, y + dy + bend, 170, y + dy - bend, SIZE, y + dy);
        ctx.stroke();
      }
    }
    speckle(ctx, random, 500, 14, 1, 0.3, 150);
  } },
  // Hand-trowelled plaster: broad, shallow strokes in every direction, running on across the edges.
  plaster: { tile: [2.6, 2.6], color: 0xd8d2c4, resolution: 2, gain: 1.4, strength: 0.9, paint(ctx, random) {
    mottle(ctx, random, 40, 80, 0.035);
    trowel(ctx, random, 420);
    speckle(ctx, random, 9000, 2, 1.4, 0.08);
  } },
  // Plain mineral boards: a fine joint and scattered pinholes.
  ceiling: { tile: [0.6, 0.6], color: 0xdcdad2, gain: 1.35, strength: 0.7, paint(ctx, random) {
    ctx.fillStyle = grey(232);
    ctx.fillRect(0, 0, SIZE, SIZE);
    mottle(ctx, random, 14, 60, 0.05);
    speckle(ctx, random, 260, 5, 3, 0.35, 190);
    frame(ctx, 0, 4, grey(120));
  } },
  // Pressed ceiling panels: a stepped border and a rosette.
  ceilingOrnate: { tile: [0.9, 0.9], color: 0xdcd6c8, gain: 1.65, strength: 2, paint(ctx, random) {
    mottle(ctx, random, 20, 60, 0.07);
    frame(ctx, 0, 6, grey(105));
    frame(ctx, 12, 6, grey(242));
    frame(ctx, 20, 3, grey(135));
    frame(ctx, 34, 3, grey(230));
    for (let i = 0; i < 16; i++) {
      ctx.save();
      ctx.translate(128, 128);
      ctx.rotate((i / 16) * Math.PI * 2);
      ctx.fillStyle = grey(i % 2 ? 236 : 222);
      ctx.strokeStyle = grey(130);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, i % 2 ? -54 : -38, 7, i % 2 ? 20 : 17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    for (const [radius, shade] of [[17, 140], [13, 240], [5, 150]]) {
      ctx.fillStyle = grey(shade);
      ctx.beginPath();
      ctx.arc(128, 128, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const x of [54, 202]) for (const y of [54, 202]) for (const [radius, shade] of [[12, 140], [9, 238], [3, 150]]) {
      ctx.fillStyle = grey(shade);
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    speckle(ctx, random, 1800, 3, 3, 0.1);
  } },
  concrete: { tile: [1.4, 1.4], color: 0x9a9a95, gain: 1.65, strength: 1.6, paint(ctx, random) {
    mottle(ctx, random, 60, 60, 0.045);
    speckle(ctx, random, 7000, 3, 3, 0.3);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = grey(80, 0.5);
      ctx.beginPath();
      ctx.arc(random() * SIZE, random() * SIZE, 0.6 + random() * 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  } },
  // Painted steel: the fine grain of the coat and a few scratches.
  steel: { tile: [0.5, 0.5], color: 0x8d9498, gain: 1.6, strength: 0.7, paint(ctx, random) {
    mottle(ctx, random, 30, 50, 0.1);
    speckle(ctx, random, 9000, 2, 2, 0.28);
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = grey(250, 0.3);
      tiled(ctx, random() * SIZE, random() * SIZE, 6 + random() * 30, 0.8);
    }
  } },
  brass: { tile: [0.5, 0.2], color: 0xb8934e, grain: true, gain: 1.5, strength: 0.5, paint(ctx, random) {
    speckle(ctx, random, 2600, 90, 1, 0.22);
    mottle(ctx, random, 36, 34, 0.17);
  } },
  velvet: { tile: [0.3, 0.3], color: 0x7c2632, gain: 1.75, strength: 1, paint(ctx, random) {
    mottle(ctx, random, 40, 42, 0.15);
    speckle(ctx, random, 9000, 1.5, 5, 0.32);
  } },
  // Bookcloth and other plain weaves.
  cloth: { tile: [0.12, 0.12], color: 0x8d8674, gain: 1.75, strength: 1, paint(ctx, random) {
    for (let y = 0; y < SIZE; y += 8) for (let x = 0; x < SIZE; x += 8) {
      const over = ((x + y) / 8) % 2 === 0;
      ctx.fillStyle = grey((over ? 215 : 165) + random() * 35);
      ctx.fillRect(x, y, 8, 8);
      ctx.fillStyle = 'rgba(0,0,0,.16)';
      if (over) ctx.fillRect(x, y + 6, 8, 2);
      else ctx.fillRect(x + 6, y, 2, 8);
    }
  } },
  // A woven edging: two cords and a running chevron.
  braid: { tile: [0.11, 0.055], color: 0xb0954f, grain: true, gain: 1.9, strength: 1.5, paint(ctx) {
    for (let x = -64; x < SIZE + 64; x += 32) for (const side of [0, 1]) {
      ctx.strokeStyle = grey((x / 32) & 1 ? 225 : 160);
      ctx.lineWidth = 15;
      ctx.beginPath();
      ctx.moveTo(x, side ? 212 : 44);
      ctx.lineTo(x + 46, 128);
      ctx.stroke();
    }
    for (const y of [10, 226]) for (let x = 0; x < SIZE; x += 16) {
      ctx.fillStyle = grey(240);
      ctx.fillRect(x + 1, y, 11, 20);
    }
  } },
  // Screwed cladding panels with a brushed face.
  panel: { tile: [1.2, 1.2], color: 0xa8adb0, gain: 1.65, strength: 1.4, paint(ctx, random) {
    speckle(ctx, random, 3000, 60, 1, 0.16);
    mottle(ctx, random, 24, 70, 0.1);
    frame(ctx, 0, 5, grey(60));
    frame(ctx, 4, 2, grey(245));
    for (const x of [16, 128, 240]) for (const y of [16, 240]) {
      ctx.fillStyle = grey(90);
      ctx.beginPath();
      ctx.arc(x, y, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = grey(225);
      ctx.beginPath();
      ctx.arc(x, y, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
  } },
  soil: { tile: [0.7, 0.7], color: 0x5c4733, gain: 2.2, strength: 3, paint(ctx, random) {
    for (let i = 0; i < 2600; i++) {
      const r = 1.5 + random() * 6, x = random() * SIZE, y = random() * SIZE;
      ctx.fillStyle = grey(85 + random() * 150, 0.75);
      for (const dx of [-SIZE, 0, SIZE]) for (const dy of [-SIZE, 0, SIZE]) {
        ctx.beginPath();
        ctx.ellipse(x + dx, y + dy, r, r * 0.7, i, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } },
  water: { tile: [0.9, 0.9], color: 0x4a7f8c, gain: 1.4, strength: 1, paint(ctx, random) {
    mottle(ctx, random, 110, 26, 0.2);
  } },
  // Handmade paper: long fibres in a soft sheet.
  washi: { tile: [0.7, 0.7], color: 0xeee6d2, gain: 1.4, strength: 0.4, paint(ctx, random) {
    mottle(ctx, random, 40, 44, 0.1);
    for (let i = 0; i < 420; i++) {
      ctx.strokeStyle = grey(random() > 0.35 ? 250 : 150, 0.2 + random() * 0.25);
      ctx.lineWidth = 0.5 + random() * 0.9;
      const x = random() * SIZE, y = random() * SIZE, turn = random() * Math.PI * 2, length = 8 + random() * 26;
      for (const dx of [-SIZE, 0, SIZE]) for (const dy of [-SIZE, 0, SIZE]) {
        ctx.beginPath();
        ctx.moveTo(x + dx, y + dy);
        ctx.quadraticCurveTo(x + dx + Math.cos(turn + 0.6) * length * 0.5, y + dy + Math.sin(turn + 0.6) * length * 0.5, x + dx + Math.cos(turn) * length, y + dy + Math.sin(turn) * length);
        ctx.stroke();
      }
    }
  } },
  // An earthen wall finished with sand and chopped straw.
  earth: { tile: [0.9, 0.9], color: 0xb59c74, gain: 1.55, strength: 1.1, paint(ctx, random) {
    mottle(ctx, random, 50, 46, 0.07);
    speckle(ctx, random, 11000, 2, 2, 0.26);
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = grey(random() > 0.5 ? 250 : 120, 0.4);
      tiled(ctx, random() * SIZE, random() * SIZE, 3 + random() * 7, 1);
    }
  } },
  // The cut edges of pages.
  paper: { tile: [0.2, 0.05], color: 0xe8dfc8, grain: true, gain: 1.35, strength: 0.5, paint(ctx, random) {
    for (let y = 0; y < SIZE; y += 4) {
      ctx.fillStyle = grey(170 + random() * 80, 0.6);
      ctx.fillRect(0, y, SIZE, 3);
    }
  } },
  // A painted wall: the faint texture left by a roller.
  wall: { tile: [1.3, 1.3], color: 0xeee8dc, resolution: 2, gain: 1.25, strength: 0.7, roughness: [1, 0.85], paint(ctx, random) {
    ctx.fillStyle = grey(208);
    ctx.fillRect(0, 0, SIZE, SIZE);
    mottle(ctx, random, 40, 70, 0.025);
    speckle(ctx, random, 9000, 2, 2, 0.13, 60);
  } },
  // Glazed wall tiles, 15 cm square.
  tile: { tile: [0.6, 0.6], color: 0xe6e4da, resolution: 2, gain: 1.15, strength: 2.4, roughness: [0.95, 0.22], paint(ctx, random) {
    tiles(ctx, random, 4, 4, 2.2, 0.05);
    mottle(ctx, random, 10, 60, 0.05);
  } },
  // Worn floor tiles, 30 cm square.
  floorTile: { tile: [1.2, 1.2], color: 0x9a9a94, resolution: 2, gain: 1.35, strength: 1.6, roughness: [0.95, 0.5], paint(ctx, random) {
    tiles(ctx, random, 4, 4, 1.6, 0.1);
    speckle(ctx, random, 5000, 2, 2, 0.16);
    mottle(ctx, random, 40, 46, 0.1);
    scratches(ctx, random, 60);
  } },
  brick: { tile: [0.88, 0.6], color: 0x9c5a45, resolution: 2, gain: 1.45, strength: 2.6, roughness: [1, 0.8], paint(ctx, random) {
    tiles(ctx, random, 4, 8, 4, 0.22, 0.5);
    speckle(ctx, random, 8000, 3, 2, 0.24);
  } },
  asphalt: { tile: [1, 1], color: 0x4a4c4f, resolution: 2, gain: 1.6, strength: 2.2, roughness: [1, 0.85], paint(ctx, random) {
    pebbles(ctx, random, 5200, 0.8, 2.6, 0.7);
    mottle(ctx, random, 30, 60, 0.1);
  } },
  // Crushed stone, such as the bed of a railway track.
  gravel: { tile: [1, 1], color: 0x7d7a74, resolution: 2, gain: 1.7, strength: 4, roughness: [1, 0.85], paint(ctx, random) {
    ctx.fillStyle = grey(60);
    ctx.fillRect(0, 0, SIZE, SIZE);
    for (const [count, size] of [[500, 9], [700, 7], [500, 5]])
      for (let i = 0; i < count; i++) stone(ctx, random, random() * SIZE, random() * SIZE, size * (0.6 + random() * 0.6));
  } },
  // Brushed stainless steel.
  metal: { tile: [0.6, 0.6], grain: true, color: 0xb4b8bb, gain: 1.35, strength: 0.35, roughness: [0.7, 0.34], metalness: 0.55, paint(ctx, random) {
    speckle(ctx, random, 3000, 120, 1, 0.2);
    mottle(ctx, random, 18, 70, 0.08);
    scratches(ctx, random, 16);
  } },
  // Old painted metal: rust under chipped paint.
  rust: { tile: [0.8, 0.8], color: 0x8a5a3c, resolution: 2, gain: 1.6, strength: 2.2, roughness: [1, 0.6], paint(ctx, random) {
    mottle(ctx, random, 90, 40, 0.3);
    speckle(ctx, random, 9000, 3, 3, 0.3);
    pebbles(ctx, random, 260, 1, 5, 0.35);
  } },
  // Tactile paving, 30 cm square: dots mark a place to stop.
  tactileDots: { tile: [0.3, 0.3], color: 0xe3b21c, resolution: 2, gain: 1.15, strength: 3.2, roughness: [0.95, 0.6], paint(ctx, random) {
    tactile(ctx, random, (x, y) => { ctx.beginPath(); ctx.arc(x, y, 13, 0, Math.PI * 2); ctx.fill(); });
  } },
  // Bars show the way along the longer side.
  tactileBars: { tile: [0.3, 0.3], grain: true, color: 0xe3b21c, resolution: 2, gain: 1.15, strength: 3.2, roughness: [0.95, 0.6], paint(ctx, random) {
    tactile(ctx, random, null);
  } }
};

export const SURFACE_KINDS = Object.freeze(Object.keys(KINDS));
const kindOf = (kind) => {
  if (!Object.hasOwn(KINDS, kind)) throw new Error(`surface: 知らない質感 ${kind}（使えるのは ${SURFACE_KINDS.join('・')}）`);
  return KINDS[kind];
};

export function surface(material, kind, { gain = kindOf(kind).gain } = {}) {
  const { tile, grain = false, strength, paint, roughness, metalness, resolution = 1 } = KINDS[kind];
  const random = seededRandom(kind.length * 977 + kind.charCodeAt(0));
  material.map = proceduralTexture({ key: 'surface:' + kind, size: SIZE * resolution, fill: '#d0d0d0', paint: (ctx) => {
    ctx.scale(resolution, resolution);
    paint(ctx, random);
  } });
  material.normalMap = normalMapFrom(material.map, { key: 'surface:' + kind + ':normal', strength });
  if (roughness) {
    material.roughnessMap = roughnessMapFrom(material.map, { key: 'surface:' + kind + ':roughness', range: roughness });
    material.roughness = 1;
  }
  if (metalness !== undefined) material.metalness = metalness;
  material.color.multiplyScalar(gain);
  material.userData.surface = { kind, tile, grain, gain };
  return material;
}

/**
 * 質感の付いた材質を作る。
 * @param {string} kind 質感の名前（SURFACE_KINDS）
 * @param {THREE.MeshStandardMaterialParameters} [options] color（省略すると質感ごとの色）など、材質の指定
 */
export function surfaceMaterial(kind, options = {}) {
  const { color } = kindOf(kind);
  const material = surface(new THREE.MeshStandardMaterial({ color, roughness: 0.85 }), kind);
  const { color: tint, ...rest } = options;
  if (tint !== undefined) surfaceColor(material, tint);
  material.setValues(rest);
  return material;
}

/** 質感の付いた材質の色を変える。画像で暗くなる分を補う。 */
export function surfaceColor(material, color) {
  material.color.set(color).multiplyScalar(material.userData.surface?.gain ?? 1);
  return material;
}

/**
 * 質感の付いたメッシュを作る。模様を実寸に合わせるため、geometry の UV を書き換える。
 * @param {THREE.BufferGeometry} geometry
 * @param {string | THREE.Material} kind 質感の名前か、surfaceMaterial() で作った材質（複数のメッシュで共有する場合）
 * @param {THREE.MeshStandardMaterialParameters} [options] kind が名前のときの、材質の指定
 */
export function surfaceMesh(geometry, kind, options = {}) {
  const shared = kind?.isMaterial;
  if (shared && !kind.userData.surface) throw new Error('surfaceMesh: 材質は surfaceMaterial() で作ってください');
  if (shared && Object.keys(options).length) throw new Error('surfaceMesh: 材質を渡す場合、色などは材質に指定してください');
  const material = shared ? kind : surfaceMaterial(kind, options);
  const mesh = new THREE.Mesh(surfaceUV(geometry, material), material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// The directions in which u and v grow on the faces of a box: +x, -x, +y, -y, +z, -z.
const BOX_AXES = [[[2, -1], [1, 1]], [[2, 1], [1, 1]], [[0, 1], [2, -1]], [[0, 1], [2, 1]], [[0, 1], [1, 1]], [[0, -1], [1, 1]]];

// Changes the geometry: give it one of its own, or one shared only by parts with the same surface.
// at: where a box that is not turned stands. Tiles and other patterns without grain then run on from one box to the next.
export function surfaceUV(geometry, material, at = null) {
  const { tile, grain } = material.userData.surface;
  const { uv, position } = geometry.attributes;
  const { width, height, depth } = geometry.parameters ?? {};
  const set = (i, u, v, across, along) => (grain && along > across
    ? uv.setXY(i, (v * along) / tile[0], (u * across) / tile[1])
    : uv.setXY(i, (u * across) / tile[0], (v * along) / tile[1]));
  if (geometry.userData.metricUV) {
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tile[0], uv.getY(i) / tile[1]);
  } else if (depth && position.count === 24) {
    // Patterns are centred on each face. Grain starts at a different place for each size.
    const start = grain ? (width * 7.3 + height * 3.1 + depth * 5.7) % 1 : 0;
    for (let i = 0; i < 24; i++) {
      const face = Math.floor(i / 4);
      set(i, uv.getX(i) - 0.5 + start, uv.getY(i) - 0.5 + start, face < 2 ? depth : width, face === 2 || face === 3 ? depth : height);
      if (!at || grain) continue;
      const [across, along] = BOX_AXES[face].map(([axis, sign]) => at[axis] * sign);
      uv.setXY(i, uv.getX(i) + across / tile[0], uv.getY(i) + along / tile[1]);
    }
  } else if (width && height && position.count === 4) {
    for (let i = 0; i < 4; i++) set(i, uv.getX(i), uv.getY(i), width, height);
  } else {
    // Around an upright axis: whole repeats, so that the pattern closes.
    geometry.computeBoundingBox();
    const size = geometry.boundingBox.getSize(new THREE.Vector3());
    const around = Math.max(size.x, size.z) * Math.PI;
    const turns = Math.max(1, Math.round(around / tile[grain ? 1 : 0]));
    // A turned profile is measured along its curve, so that ledges are not streaked.
    const points = geometry.type === 'LatheGeometry' ? geometry.parameters.points : null;
    const lengths = [0];
    for (let j = 1; j < points?.length; j++) lengths.push(lengths[j - 1] + points[j].distanceTo(points[j - 1]));
    for (let i = 0; i < uv.count; i++) {
      const v = points ? lengths[i % points.length] : uv.getY(i) * size.y;
      if (grain) uv.setXY(i, v / tile[0], uv.getX(i) * turns);
      else uv.setXY(i, uv.getX(i) * turns, v / tile[1]);
      // The flat ends of a cylinder are cut from the sheet.
      if (geometry.type === 'CylinderGeometry' && Math.abs(geometry.attributes.normal.getY(i)) === 1) uv.setXY(i, position.getX(i) / tile[0], position.getZ(i) / tile[1]);
    }
  }
  return geometry;
}

export function slopeUV(source, tile, scale = [1, 1, 1]) {
  const geometry = source.toNonIndexed();
  geometry.scale(...scale);
  geometry.computeVertexNormals();
  const { position, normal, uv } = geometry.attributes;
  const p = new THREE.Vector3(), n = new THREE.Vector3(), along = new THREE.Vector3(), up = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    n.fromBufferAttribute(normal, i);
    along.set(n.z, 0, -n.x);
    if (along.lengthSq() < 1e-6) along.set(1, 0, 0);
    up.crossVectors(n, along.normalize());
    uv.setXY(i, p.dot(along) / tile, p.dot(up) / tile);
  }
  // An index lets the roof merge with the boxes of the same material.
  geometry.setIndex(Array.from({ length: position.count }, (_, i) => i));
  return geometry;
}
