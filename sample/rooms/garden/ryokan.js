import * as THREE from 'three';
import { proceduralTexture } from 'metaroom/procedural-texture.js';
import { surface } from 'metaroom/surfaces.js';
import { createEntrance, ENTRANCE_OPENING_X, ENTRANCE_THRESHOLD_DEPTH } from '../../../extrapack/src/rooms/which-shoji/entrance.js';
import { makeSign } from '../../../extrapack/src/rooms/which-shoji/materials.js';
import { destinationPicture } from '../../world-door.js';
import { foliage } from './kit.js';
import { material } from './materials.js';
import { RYOKAN_SITE, RYOKAN_PORCH_STEP } from './ryokan-site.js';

// Rows of round and flat clay tiles. One repeat covers a square metre.
const tileMaterial = () => material(0x59636b, { roughness: 0.55, side: THREE.DoubleSide, map: proceduralTexture({
  key: 'garden:kawara', size: 256, fill: '#b9bcbd',
  paint(ctx, w) {
    for (let column = 0; column < 4; column++) for (let x = 0; x < 64; x++) {
      // The round tile, then the hollow of the flat one.
      const shade = x < 22 ? 120 + 125 * Math.sin(x / 22 * Math.PI) : 178 - 60 * Math.sin((x - 22) / 42 * Math.PI);
      ctx.fillStyle = `rgb(${shade},${shade},${shade + 3})`;
      ctx.fillRect(column * 64 + x, 0, 1, w);
    }
    for (let y = 0; y < w; y += 64) {
      ctx.fillStyle = '#0000008c'; ctx.fillRect(0, y, w, 5);
      ctx.fillStyle = '#ffffff30'; ctx.fillRect(0, y + 5, w, 4);
      for (let i = 0; i < 4; i++) { ctx.fillStyle = (i * 5 + y / 64 * 3) % 7 < 3 ? '#00000018' : '#ffffff12'; ctx.fillRect(i * 64, y, 64, 64); }
    }
  }
}) });

// Four roof planes from an outer rectangle (half sizes a, b at the height low) up to an inner one.
// The eaves are closed with a rim, hollow a little on the way up and lift towards the corners.
function roofSlopes(outer, inner, { low, high, lift = 0.2, rim = 0.14, sides = ['front', 'back', 'left', 'right'] }) {
  const position = [], uv = [], index = [], across = 16, up = 5;
  const mix = THREE.MathUtils.lerp;
  for (const side of sides) {
    const alongX = side === 'front' || side === 'back', sign = side === 'front' || side === 'right' ? 1 : -1;
    const start = position.length / 3, climb = Math.hypot(high - low, alongX ? outer.b - inner.b : outer.a - inner.a);
    for (let row = -1; row <= up; row++) for (let i = 0; i <= across; i++) {
      const s = i / across * 2 - 1, t = Math.max(0, row) / up;
      const a = mix(outer.a, inner.a, t), b = mix(outer.b, inner.b, t);
      const y = low + (high - low) * (0.78 * t + 0.22 * t * t) + lift * Math.abs(s) ** 4 * (1 - t) ** 2 - (row < 0 ? rim : 0);
      position.push(...(alongX ? [a * s, y, b * sign] : [a * sign, y, b * s]));
      uv.push((alongX ? a : b) * s, t * climb - (row < 0 ? rim : 0));
    }
    for (let row = 0; row <= up; row++) for (let i = 0; i < across; i++) {
      const p = start + row * (across + 1) + i, q = p + across + 1;
      index.push(...(alongX === (sign > 0) ? [p, p + 1, q, p + 1, q + 1, q] : [p, q, p + 1, p + 1, q, q + 1]));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
// The undulating gable over the entrance: its height across the porch.
const PORCH = 2.95;
const porchHeight = x => 3.02 + 0.86 * Math.exp(-((x / 1.2) ** 2)) + 0.14 * Math.abs(x / PORCH) ** 5;
// A band that follows the porch roof, from `under` to `over` its line, extruded along Z.
function porchBand(under, over, depth, half = PORCH) {
  const shape = new THREE.Shape(), steps = 36, at = i => -half + i / steps * half * 2;
  for (let i = 0; i <= steps; i++) shape[i ? 'lineTo' : 'moveTo'](at(i), porchHeight(at(i)) + over);
  for (let i = steps; i >= 0; i--) shape.lineTo(at(i), typeof under === 'number' ? porchHeight(at(i)) + under : under(at(i)));
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
}

// A two-storey inn to the right of the hotel. Its sliding doors open into a hall with a view of the inn.
export function createRyokanExterior(kit, m) {
  const { x, z, width, depth } = RYOKAN_SITE;
  const wood = surface(material(0x5d3c28), 'wood', { gain: 1.4 }), pale = surface(material(0xa5794d), 'wood', { gain: 1.3 });
  const plaster = surface(material(0xe2d8c0), 'earth', { gain: 1.2 }), stone = surface(material(0x8b887d), 'concrete', { gain: 1.3 });
  const tiles = tileMaterial(), ridgeTile = surface(material(0x454e55, { roughness: 0.55 }), 'concrete');
  const paper = surface(material(0xeadcb9, { emissive: 0xd99a4e, emissiveIntensity: 0.16 }), 'washi', { gain: 1.2 });
  const lantern = material(0xf6e6c2, { emissive: 0xffb45c, emissiveIntensity: 0.45 });
  const indigo = surface(material(0x2c3d5c, { side: THREE.DoubleSide }), 'cloth', { gain: 1.4 });
  const gold = material(0xc8a04c, { roughness: 0.4, metalness: 0.4 }), ink = material(0x1f1d1b);
  const front = depth / 2;
  const b = (dx, y, dz, w, h, d, mat) => kit.box(x + dx, y, z + dz, w, h, d, mat);
  const put = (geometry, mat, dx, y, dz) => kit.mesh(geometry, mat, x + dx, y, z + dz);
  function bar(from, to, radius, mat) {
    const a = new THREE.Vector3(...from), c = new THREE.Vector3(...to), length = a.distanceTo(c);
    const part = put(kit.cylinder(radius, radius, 1, 8), mat, ...a.clone().add(c).multiplyScalar(0.5).toArray());
    part.scale.y = length;
    part.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), c.sub(a).normalize());
  }
  // A window of paper behind upright bars, facing +Z, or +-X with side.
  function lattice(at, y, w, h, side = 0, plane = 0, gap = 0.13) {
    const part = (along, py, out, pw, ph, pd, mat) => side
      ? b(side * (plane + out), py, at + along, pd, ph, pw, mat) : b(at + along, py, plane + out, pw, ph, pd, mat);
    part(0, y, 0.02, w, h, 0.05, paper);
    for (const end of [-1, 1]) { part(0, y + end * h / 2, 0.07, w + 0.1, 0.08, 0.13, wood); part(end * w / 2, y, 0.07, 0.08, h, 0.13, wood); }
    const count = Math.round(w / gap);
    for (let i = 1; i < count; i++) part(-w / 2 + w * i / count, y, 0.07, 0.035, h, 0.05, wood);
    part(0, y + h * 0.22, 0.06, w, 0.03, 0.04, wood);
  }

  // Ground floor: boarded below, earthen plaster above, posts and rails between.
  // The walls stand around the entrance hall.
  const { hall } = RYOKAN_SITE, inner = front - hall.depth;
  const sideWidth = width / 2 - hall.half, sideX = hall.half + sideWidth / 2;
  for (const side of [-1, 1]) {
    b(side * (sideX + 0.06), 0.17, 0, sideWidth + 0.12, 0.34, depth + 0.24, stone);
    b(side * sideX, 1.75, 0, sideWidth, 2.9, depth, plaster);
    kit.solid(x + side * (sideX + 0.06), z, sideWidth + 0.12, depth + 0.24);
  }
  b(0, 1.75, (inner - front) / 2, hall.half * 2, 2.9, depth - hall.depth, plaster);
  b(0, (hall.height + 3.2) / 2, front - hall.depth / 2, hall.half * 2, 3.2 - hall.height, hall.depth, plaster);
  kit.solid(x, z + (inner - front) / 2, hall.half * 2, depth - hall.depth);
  // The hall: boards, a step of polished wood, posts, a paper lantern and the inn beyond.
  b(0, 0.115, front - hall.depth / 2, hall.half * 2, 0.23, hall.depth, pale);
  kit.solid(x, z + front - hall.depth / 2, hall.half * 2, hall.depth, { topY: 0.23 });
  b(0, hall.height - 0.03, front - hall.depth / 2, hall.half * 2, 0.06, hall.depth, pale);
  for (let i = 0; i < 4; i++) b(0, hall.height - 0.1, front - 0.2 - i * 0.42, hall.half * 2, 0.09, 0.09, wood);
  for (const side of [-1, 1]) {
    b(side * (hall.half - 0.02), 0.62, front - hall.depth / 2, 0.05, 0.78, hall.depth, wood);
    for (const dz of [0.1, hall.depth - 0.1]) b(side * (hall.half - 0.04), 1.36, front - dz, 0.1, 2.26, 0.12, wood);
  }
  for (const dx of [-0.66, 0.66]) b(dx, 1.36, inner + 0.08, 0.1, 2.26, 0.14, wood);
  for (const side of [-1, 1]) {
    b(side * 1.05, 1.36, inner + 0.03, 0.7, 2.26, 0.04, paper);
    for (let i = 1; i < 5; i++) b(side * 1.05 - 0.35 + i * 0.14, 1.36, inner + 0.06, 0.025, 2.26, 0.03, wood);
    for (const y of [0.7, 1.36, 2.02]) b(side * 1.05, y, inner + 0.06, 0.7, 0.025, 0.03, wood);
  }
  const picture = destinationPicture(1.22, 2.26);
  picture.position.set(x, 1.36, z + inner + 0.03);
  kit.group.add(picture);
  const posts = [-6.93, -5.2, -3.35, 3.35, 5.2, 6.93];
  for (const dx of posts) b(dx, 1.75, front + 0.03, 0.17, 2.9, 0.17, wood);
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 5; i++) b(side * (width / 2 + 0.03), 1.75, -front + i * depth / 5, 0.17, 2.9, 0.17, wood);
    for (const [y, h] of [[0.38, 0.12], [1.02, 0.1], [3.08, 0.16]]) {
      if (y < 3) b(side * 5.15, y, front + 0.04, 3.7, h, 0.13, wood);
      b(side * (width / 2 + 0.04), y, 0, 0.13, h, depth, wood);
    }
    // Overlapping boards held by battens.
    b(side * 5.15, 0.7, front + 0.02, 3.6, 0.56, 0.06, pale);
    for (let i = 0; i < 10; i++) b(side * 5.15 - 1.62 + i * 0.36, 0.7, front + 0.06, 0.045, 0.56, 0.04, wood);
    b(side * (width / 2 + 0.02), 0.7, 0, 0.06, 0.56, depth - 0.2, pale);
    for (const dx of [4.28, 6.06]) lattice(side * dx, 1.95, 1.45, 1.6, 0, front);
    for (const dz of [-2.7, 0, 2.7]) lattice(dz, 1.95, 1.5, 1.5, side, width / 2);
  }
  b(0, 3.08, front + 0.04, width, 0.16, 0.13, wood);

  // Upper floor: a run of paper screens behind a railing.
  const upper = { w: 10.4, d: 5.6, floor: 3.95, h: 2.15 }, upperFront = upper.d / 2;
  b(0, upper.floor + upper.h / 2, 0, upper.w, upper.h, upper.d, plaster);
  for (let i = 0; i <= 6; i++) b(-upper.w / 2 + 0.06 + i * (upper.w - 0.12) / 6, upper.floor + upper.h / 2, upperFront + 0.03, 0.14, upper.h, 0.14, wood);
  for (let i = 0; i < 6; i++) lattice(-upper.w / 2 + (i + 0.5) * upper.w / 6, upper.floor + 1.08, 1.42, 1.45, 0, upperFront, 0.24);
  for (const side of [-1, 1]) {
    for (const dz of [-1.4, 1.4]) lattice(dz, upper.floor + 1.08, 1.7, 1.45, side, upper.w / 2, 0.24);
    for (const dz of [-1, 0, 1]) b(side * (upper.w / 2 + 0.03), upper.floor + upper.h / 2, dz * (upperFront - 0.06), 0.14, upper.h, 0.14, wood);
  }
  const rail = upperFront + 0.5;
  b(0, upper.floor + 0.12, rail - 0.22, upper.w + 0.2, 0.08, 0.6, pale);
  for (const [y, size] of [[0.72, 0.075], [0.46, 0.045]]) b(0, upper.floor + y, rail, upper.w + 0.3, size, size, wood);
  for (let i = 0; i <= 18; i++) b(-upper.w / 2 + i * upper.w / 18, upper.floor + 0.42, rail, i % 3 ? 0.035 : 0.08, i % 3 ? 0.56 : 0.72, i % 3 ? 0.035 : 0.08, wood);

  // Roofs: a skirt around the ground floor, then a hipped gable over the upper one.
  const skirt = [{ a: width / 2 + 1, b: front + 1.05 }, { a: upper.w / 2 + 0.05, b: upperFront + 0.05 }];
  put(roofSlopes(...skirt, { low: 3.06, high: 4.06, lift: 0.22 }), tiles, 0, 0, 0);
  const eaves = { a: upper.w / 2 + 1.15, b: upperFront + 1.15 }, gable = { a: 4.1, b: 1.75 };
  const eaveY = upper.floor + upper.h - 0.05, gableY = eaveY + 1.05, ridgeY = gableY + 1.3;
  put(roofSlopes(eaves, gable, { low: eaveY, high: gableY, lift: 0.34 }), tiles, 0, 0, 0);
  put(roofSlopes({ a: gable.a + 0.35, b: gable.b + 0.05 }, { a: gable.a + 0.35, b: 0 }, { low: gableY - 0.02, high: ridgeY, lift: 0.04, sides: ['front', 'back'] }), tiles, 0, 0, 0);
  // The soffits and their rafters.
  for (const [[out, into], y] of [[skirt, 2.95], [[eaves, { a: upper.w / 2, b: upperFront }], eaveY - 0.11]]) {
    put(roofSlopes({ a: out.a - 0.04, b: out.b - 0.04 }, into, { low: y, high: y + 0.18, lift: 0.2, rim: 0 }), pale, 0, 0, 0).material.side = THREE.DoubleSide;
    const reach = out.b - into.b, count = Math.round(into.a * 2 / 0.46);
    for (let i = 0; i <= count; i++) {
      const dx = -into.a + i / count * into.a * 2;
      b(dx, y + 0.05, into.b + reach / 2 - 0.05, 0.06, 0.09, reach - 0.08, wood).rotation.x = 0.18 / reach;
    }
  }
  for (const side of [-1, 1]) {
    const face = new THREE.Shape([[-gable.b, 0], [gable.b, 0], [0, ridgeY - gableY - 0.06]].map(p => new THREE.Vector2(...p)));
    const wall = put(new THREE.ExtrudeGeometry(face, { depth: 0.06, bevelEnabled: false }), plaster, side * gable.a - 0.03, gableY, 0);
    wall.rotation.y = Math.PI / 2;
    for (const end of [-1, 1]) bar([side * (gable.a + 0.34), gableY - 0.05, end * (gable.b + 0.04)], [side * (gable.a + 0.34), ridgeY - 0.06, 0], 0.075, wood);
    for (const dz of [-0.8, -0.4, 0, 0.4, 0.8]) b(side * (gable.a + 0.04), gableY + (1 - Math.abs(dz) / gable.b) * 0.55, dz, 0.04, (1 - Math.abs(dz) / gable.b) * 1.05, 0.05, wood);
    b(side * (gable.a + 0.36), ridgeY - 0.32, 0, 0.05, 0.4, 0.22, gold);
    // Ridge ends.
    b(side * (gable.a + 0.42), ridgeY + 0.2, 0, 0.14, 0.52, 0.42, ridgeTile);
    for (const end of [-1, 1]) {
      bar([side * gable.a, gableY + 0.08, end * gable.b], [side * (eaves.a - 0.05), eaveY + 0.42, end * (eaves.b - 0.05)], 0.1, ridgeTile);
      bar([side * upper.w / 2, 4.14, end * upperFront], [side * (width / 2 + 0.95), 3.36, end * (front + 1)], 0.09, ridgeTile);
    }
  }
  for (const [y, w, h] of [[0.07, 0.36, 0.14], [0.2, 0.28, 0.12]]) b(0, ridgeY + y, 0, gable.a * 2 + 0.8, h, w, ridgeTile);
  bar([-gable.a - 0.42, ridgeY + 0.29, 0], [gable.a + 0.42, ridgeY + 0.29, 0], 0.1, ridgeTile);

  // The porch: round posts under an undulating gable.
  b(0, 0.06, front + 0.95, 5.7, 0.12, 1.7, stone);
  kit.solid(x, z + front + 0.95, 5.7, 1.7, { topY: 0.12 });
  kit.solid(x, z + front + (ENTRANCE_THRESHOLD_DEPTH + RYOKAN_PORCH_STEP.depth) / 2, RYOKAN_PORCH_STEP.width, ENTRANCE_THRESHOLD_DEPTH + RYOKAN_PORCH_STEP.depth, { topY: 0.23 });
  // Start the raised step exactly where the entrance threshold ends.
  b(0, RYOKAN_PORCH_STEP.y, front + ENTRANCE_THRESHOLD_DEPTH + RYOKAN_PORCH_STEP.depth / 2,
    RYOKAN_PORCH_STEP.width, RYOKAN_PORCH_STEP.height, RYOKAN_PORCH_STEP.depth, stone);
  for (const dx of [-2.12, 2.12]) {
    put(kit.cylinder(0.11, 0.12, 2.66, 16), wood, dx, 1.46, front + 1.5);
    put(kit.cylinder(0.2, 0.24, 0.14, 16), stone, dx, 0.2, front + 1.5);
    kit.solid(x + dx, z + front + 1.5, 0.24, 0.24);
    b(dx, 2.7, front + 0.8, 0.14, 0.18, 1.5, wood);
  }
  b(0, 2.78, front + 1.5, 4.9, 0.22, 0.18, wood);
  put(porchBand(0, 0.12, 2.35), tiles, 0, 0, front - 0.05);
  put(porchBand(-0.06, 0, 2.25), pale, 0, 0, front - 0.02);
  put(porchBand(-0.26, 0.03, 0.09), wood, 0, 0, front + 2.2);
  put(porchBand(-0.3, -0.25, 0.1), gold, 0, 0, front + 2.204);
  put(porchBand(() => 2.88, -0.2, 0.06, 2.1), plaster, 0, 0, front + 1.48);
  for (const dx of [-0.75, 0, 0.75]) b(dx, 2.98 + (dx ? 0.05 : 0.22), front + 1.56, 0.1, dx ? 0.34 : 0.68, 0.07, wood);
  b(0, 3.58, front + 2.3, 0.3, 0.34, 0.05, gold);
  for (let i = 0; i < 3; i++) put(kit.cylinder(0.11, 0.11, 2.4, 10), ridgeTile, (i - 1) * 0.16, porchHeight((i - 1) * 0.16) + (i === 1 ? 0.24 : 0.15), front + 1.15).rotation.x = Math.PI / 2;
  put(new THREE.PlaneGeometry(1.7, 0.62), makeSign('旅館', { wood: true, ruby: 'WHICH SHOJI', width: 704, height: 256 }), 0, 2.52, front + 1.665);
  b(0, 2.52, front + 1.63, 1.84, 0.74, 0.05, ink);

  // Sliding doors behind a divided curtain, shared with the reception inside.
  for (const side of [-1, 1]) {
    lattice(side * 2.35, 1.95, 1.2, 1.6, 0, front);
    b(side * 2.35, 0.7, front + 0.02, 1.4, 0.56, 0.06, pale);
  }
  const entrance = createEntrance(kit.group, { wood, paper, pale, cloth: indigo,
    box(parent, mat, ...size) { const part = kit.box(...size, mat); parent.add(part); return part; },
    mesh(parent, geometry, mat, ...at) { const part = kit.mesh(geometry, mat, ...at); parent.add(part); return part; } });
  entrance.root.name = 'ryokan-garden-entrance';
  entrance.root.position.set(x, 0, z + front);
  // The left-hand door stays shut.
  kit.solid(x - ENTRANCE_OPENING_X, z + front + 0.17, 1.44, 0.1);
  const door = {
    set(open) { entrance.slide(open); entrance.brush(); },
    update: entrance.update, moving: entrance.moving, picture: picture.material
  };
  // Paper lanterns: ribbed bodies between black caps.
  const body = kit.geometry('chochin', () => {
    const points = [];
    for (let i = 0; i <= 20; i++) points.push(new THREE.Vector2(0.11 + 0.1 * Math.sin(i / 20 * Math.PI) ** 0.6 - (i % 2 ? 0.006 : 0), i / 20 * 0.56));
    return new THREE.LatheGeometry(points, 20);
  });
  const mark = makeSign('宿', { background: '#f6e6c2', width: 128, height: 128 });
  for (const dx of [-1.62, 1.62]) {
    put(body, lantern, dx, 1.82, front + 1.5);
    for (const y of [1.81, 2.39]) put(kit.cylinder(0.115, 0.115, 0.05, 18), ink, dx, y, front + 1.5);
    bar([dx, 2.4, front + 1.5], [dx, 2.7, front + 1.5], 0.01, ink);
    put(new THREE.PlaneGeometry(0.2, 0.22), mark, dx, 2.1, front + 1.716);
  }

  // Planting beside the porch: gravel, stones, a lantern and a trained pine.
  for (const side of [-1, 1]) {
    b(side * 5.05, 0.03, front + 0.72, 3.9, 0.06, 1.1, m.gravel);
    for (const end of [-1, 1]) bar([side * 3.1, 0.06, front + 0.72 + end * 0.57], [side * 7, 0.06, front + 0.72 + end * 0.57], 0.05, pale);
    for (const [dx, dz, r] of side < 0 ? [[3.6, 0.8, 0.3], [4.15, 0.55, 0.2], [6.5, 0.7, 0.26]] : [[3.55, 0.6, 0.22], [5.1, 0.85, 0.17], [6.6, 0.65, 0.32]]) {
      put(kit.ico(r, 1), stone, side * dx, r * 0.45, front + dz).scale.set(1.3, 0.85, 0.95);
      kit.round(x + side * dx, z + front + dz, r, { height: r });
    }
    const bx = side < 0 ? -5.5 : 4.35;
    foliage(kit, m, x + bx, 0.3, z + front + 0.72, 0.42, { squash: 0.75, variant: 2 });
    kit.round(x + bx, z + front + 0.72, 0.4, { height: 0.6 });
  }
  const lx = -4.75, lz = front + 1.02;
  for (const [y, top, bottom, h, sides] of [[0.12, 0.2, 0.24, 0.12, 6], [0.48, 0.075, 0.1, 0.62, 12], [0.83, 0.2, 0.12, 0.1, 6], [1.2, 0.06, 0.34, 0.2, 6], [1.35, 0.02, 0.07, 0.14, 10]]) put(kit.cylinder(top, bottom, h, sides), stone, lx, y, lz);
  put(kit.cylinder(0.12, 0.12, 0.22, 6), lantern, lx, 0.99, lz);
  for (let i = 0; i < 6; i++) b(lx + Math.cos(i * Math.PI / 3) * 0.135, 0.99, lz + Math.sin(i * Math.PI / 3) * 0.135, 0.045, 0.22, 0.045, stone);
  kit.round(x + lx, z + lz, 0.24, { height: 1.3 });
  const trunk = [[5.85, 0, 0.72], [5.7, 0.55, 0.8], [5.95, 1.1, 0.9], [5.75, 1.6, 0.95], [5.95, 2.05, 0.95]].map(([dx, y, dz]) => [dx, y, front + dz]);
  for (let i = 1; i < trunk.length; i++) bar(trunk[i - 1], trunk[i], 0.115 - i * 0.018, m.bark);
  for (const [dx, y, dz, r, from] of [[5.1, 1.15, 1.05, 0.5, 1], [6.6, 1.5, 0.95, 0.5, 2], [5.2, 1.85, 1, 0.42, 3], [5.95, 2.25, 0.95, 0.5, 4]]) {
    bar(trunk[from], [dx, y - 0.05, front + dz], 0.035, m.bark);
    foliage(kit, m, x + dx, y, z + front + dz, r, { squash: 0.36, variant: from % 3 });
  }
  kit.round(x + 5.85, z + front + 0.74, 0.14, { height: 2 });

  return () => {
    const lights = [-1, 1].map(side => {
      const light = new THREE.PointLight(0xffc580, 0, 7, 2);
      light.position.set(x + side * 1.6, 2, z + front + 1.2);
      kit.group.add(light);
      return light;
    });
    return { door, night: night => {
      for (const light of lights) light.intensity = night * 7;
      paper.emissiveIntensity = 0.16 + night * 0.65;
      lantern.emissiveIntensity = 0.45 + night * 0.75;
    } };
  };
}
