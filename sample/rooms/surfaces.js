// Surface detail for the plain materials of the garden and the hotel: a greyscale texture that the
// material colour tints, its normal map, and UVs in real sizes so every part shows the same scale.
//
//   surface(material, kind, { gain }): adds the maps and records the tile size in userData.surface
//   surfaceUV(geometry, material): rewrites the UVs for that tile; long parts carry the grain lengthwise
//   slopeUV(geometry, tile): UVs for the flat faces of a pitched roof, with level courses
import * as THREE from 'three';
import { normalMapFrom, proceduralTexture, seededRandom } from 'metaroom/procedural-texture.js';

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

// tile: metres covered by one repeat along and across the grain. gain: makes up for the light the map absorbs.
const KINDS = {
  wood: { tile: [1.1, 0.28], grain: true, gain: 1.75, strength: 1.2, paint(ctx, random) {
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
  plaster: { tile: [1.6, 1.6], gain: 1.6, strength: 1.4, paint(ctx, random) {
    mottle(ctx, random, 46, 60, 0.12);
    speckle(ctx, random, 5000, 5, 3, 0.16);
    for (let i = 0; i < 70; i++) {
      ctx.strokeStyle = grey(random() > 0.5 ? 245 : 130, 0.16);
      ctx.lineWidth = 1 + random() * 2;
      ctx.beginPath();
      const x = 30 + random() * 190, y = 30 + random() * 190, start = random() * 6;
      ctx.arc(x, y, 8 + random() * 22, start, start + 1.5);
      ctx.stroke();
    }
  } },
  // Pressed ceiling panels: a stepped border and a rosette.
  ceiling: { tile: [0.9, 0.9], gain: 1.65, strength: 2, paint(ctx, random) {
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
  concrete: { tile: [1.4, 1.4], gain: 1.65, strength: 1.6, paint(ctx, random) {
    mottle(ctx, random, 60, 50, 0.13);
    speckle(ctx, random, 7000, 3, 3, 0.3);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = grey(80, 0.5);
      ctx.beginPath();
      ctx.arc(random() * SIZE, random() * SIZE, 0.6 + random() * 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  } },
  // Painted steel: the fine grain of the coat and a few scratches.
  steel: { tile: [0.5, 0.5], gain: 1.6, strength: 0.7, paint(ctx, random) {
    mottle(ctx, random, 30, 50, 0.1);
    speckle(ctx, random, 9000, 2, 2, 0.28);
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = grey(250, 0.3);
      tiled(ctx, random() * SIZE, random() * SIZE, 6 + random() * 30, 0.8);
    }
  } },
  brass: { tile: [0.5, 0.2], grain: true, gain: 1.5, strength: 0.5, paint(ctx, random) {
    speckle(ctx, random, 2600, 90, 1, 0.22);
    mottle(ctx, random, 36, 34, 0.17);
  } },
  velvet: { tile: [0.3, 0.3], gain: 1.75, strength: 1, paint(ctx, random) {
    mottle(ctx, random, 40, 42, 0.15);
    speckle(ctx, random, 9000, 1.5, 5, 0.32);
  } },
  // Bookcloth and other plain weaves.
  cloth: { tile: [0.12, 0.12], gain: 1.75, strength: 1, paint(ctx, random) {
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
  braid: { tile: [0.11, 0.055], grain: true, gain: 1.9, strength: 1.5, paint(ctx) {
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
  panel: { tile: [1.2, 1.2], gain: 1.65, strength: 1.4, paint(ctx, random) {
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
  soil: { tile: [0.7, 0.7], gain: 2.2, strength: 3, paint(ctx, random) {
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
  water: { tile: [0.9, 0.9], gain: 1.4, strength: 1, paint(ctx, random) {
    mottle(ctx, random, 110, 26, 0.2);
  } },
  // Handmade paper: long fibres in a soft sheet.
  washi: { tile: [0.7, 0.7], gain: 1.4, strength: 0.4, paint(ctx, random) {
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
  earth: { tile: [0.9, 0.9], gain: 1.55, strength: 1.1, paint(ctx, random) {
    mottle(ctx, random, 50, 46, 0.07);
    speckle(ctx, random, 11000, 2, 2, 0.26);
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = grey(random() > 0.5 ? 250 : 120, 0.4);
      tiled(ctx, random() * SIZE, random() * SIZE, 3 + random() * 7, 1);
    }
  } },
  // The cut edges of pages.
  paper: { tile: [0.2, 0.05], grain: true, gain: 1.35, strength: 0.5, paint(ctx, random) {
    for (let y = 0; y < SIZE; y += 4) {
      ctx.fillStyle = grey(170 + random() * 80, 0.6);
      ctx.fillRect(0, y, SIZE, 3);
    }
  } }
};

export function surface(material, kind, { gain = KINDS[kind].gain } = {}) {
  const { tile, grain = false, strength, paint } = KINDS[kind];
  const random = seededRandom(kind.length * 977 + kind.charCodeAt(0));
  material.map = proceduralTexture({ key: 'surface:' + kind, size: SIZE, fill: '#d0d0d0', paint: (ctx) => paint(ctx, random) });
  material.normalMap = normalMapFrom(material.map, { key: 'surface:' + kind + ':normal', strength });
  material.color.multiplyScalar(gain);
  material.userData.surface = { kind, tile, grain };
  return material;
}

// Changes the geometry: give it one of its own, or one shared only by parts with the same surface.
export function surfaceUV(geometry, material) {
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
