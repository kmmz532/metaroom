// Below the subway entrance: the stairs, the landing and the ticket hall behind its glass doors.
import * as THREE from 'three';
import { bevelledBox } from 'metaroom/shapes.js';
import { surface } from 'metaroom/surfaces.js';
import { easedDoor } from '../../world-door.js';
import { GATE_SITES } from './gate-sites.js';
import { material } from './materials.js';
import { stairLine, STAIRWELL } from './stairwell-site.js';
import { STATION_SIGNS } from './station-signs.js';

const OPENING = 0.7, LINTEL = 2.12; // half the width of the doors, and their height

export function stationStairs(kit, at, { steel, green }) {
  const { half, front, top, foot, door, back, rise, run, steps, floor, open, slab } = STAIRWELL;
  const lit = [];
  const glowing = (color, kind, glow) => {
    const made = material(color, { emissive: color, emissiveIntensity: glow });
    if (kind) surface(made, kind);
    made.emissiveMap = made.map;
    lit.push([made, glow]);
    return made;
  };
  const tile = glowing(0xe9e4d6, 'tile', 0.16), granite = glowing(0x9c978c, 'concrete', 0.08), paved = glowing(0xb3ada0, 'floorTile', 0.12);
  const board = glowing(0xe2ddd2, 'plaster', 0.24), dark = material(0x2b2a2d), yellow = glowing(0xf0c22e, null, 0.2), tactile = glowing(0xe3b21c, 'tactileDots', 0.18);
  const lamp = material(0xfff6e2, { emissive: 0xfff0d2, emissiveIntensity: 1.1 });
  const wide = half * 2;

  // A doorstep that keeps the rain out, then the stairs.
  at.box(0, -0.06, (front + top) / 2, wide, 0.18, front - top, granite);
  at.solid(0, (front + top) / 2, wide, front - top, { topY: 0.03 });
  for (let k = 1; k < steps; k++) {
    const y = -rise * k, z = top - run * (k - 0.5);
    at.box(0, y - 0.15, z, wide, 0.3, run, granite);
    at.box(0, y + 0.001, z + run / 2 - 0.03, wide - 0.1, 0.008, 0.05, dark);
    at.box(0, y + 0.004, z + run / 2 - 0.03, wide - 0.14, 0.008, 0.016, yellow);
    at.solid(0, z, wide, run, { topY: y });
  }
  at.box(0, floor - 0.15, (foot + back) / 2, wide, 0.3, foot - back, paved);
  at.solid(0, (foot + back) / 2, wide, foot - back, { topY: floor });
  for (const z of [foot - 0.25, door + 0.4]) at.box(0, floor + 0.004, z, z > door + 1 ? wide - 0.1 : OPENING * 2, 0.012, 0.3, tactile);

  // The tiled walls. Bands that follow the stairs are cut from the side and laid on them.
  const under = -slab + 0.02;
  for (const s of [-1, 1]) {
    const x = s * (half + 0.03);
    at.box(x, (floor - 0.2 + 0.98) / 2, (front + open) / 2, 0.06, 0.98 - floor + 0.2, front - open, tile);
    at.box(x, (floor - 0.2 + under) / 2, (open + back) / 2, 0.06, under - floor + 0.2, open - back, tile);
    at.solid(s * (half + 0.1), (open + back) / 2, 0.2, open - back, { height: -0.05 });
  }
  const line = [front, top, foot, door].map(z => [front - z, stairLine(z)]);
  const band = (lo, hi, thick) => {
    const shape = new THREE.Shape();
    line.forEach(([d, y], i) => shape[i ? 'lineTo' : 'moveTo'](d, y + hi));
    for (const [d, y] of line.toReversed()) shape.lineTo(d, y + lo);
    return new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false }).rotateY(Math.PI / 2);
  };
  for (const [lo, hi, thick, mat] of [[-0.02, 0.2, 0.024, dark], [0.46, 0.96, 0.012, green], [0.98, 1.0, 0.018, steel]]) {
    const strip = band(lo, hi, thick);
    for (const s of [-1, 1]) at.mesh(strip, mat, s > 0 ? half - thick : -half, 0, front);
  }
  // Handrails on brackets.
  const near = half - 0.09, hand = 0.86, end = door + 0.5;
  const rail = (from, to) => (s) => {
    const dy = from[1] - to[1], dz = from[0] - to[0];
    at.tube(s * near, (from[1] + to[1]) / 2 + hand, (from[0] + to[0]) / 2, 0.021, Math.hypot(dy, dz), steel, [Math.atan2(dz, dy), 0, 0]);
  };
  const points = [[front, 0], [top, 0], [foot, floor], [end, floor]].map(([z]) => [z, stairLine(z)]);
  for (const s of [-1, 1]) {
    for (let i = 1; i < points.length; i++) rail(points[i - 1], points[i])(s);
    for (const [z, y] of points) at.mesh(kit.ico(0.0212, 2), steel, s * near, y + hand, z);
    for (let z = top - 0.4; z > end; z -= 1.15) {
      at.box(s * (near + 0.045), stairLine(z) + hand - 0.05, z, 0.09, 0.012, 0.02, steel);
      at.box(s * near, stairLine(z) + hand - 0.03, z, 0.012, 0.04, 0.02, steel);
    }
  }

  // The ground over the landing, and its ceiling with lamps.
  const cover = (open + back) / 2, length = open - back;
  at.box(0, -slab / 2 - 0.005, cover, wide + 0.12, slab - 0.01, length, board);
  at.solid(0, cover, wide + 0.4, length, { topY: 0, minY: -slab });
  for (const z of [foot - 0.7, door + 0.8, (door + back) / 2]) {
    at.box(0, -slab - 0.02, z, 1.5, 0.05, 0.26, steel);
    at.box(0, -slab - 0.04, z, 1.4, 0.03, 0.18, lamp);
  }
  // Lamps along the walls of the stairs.
  for (const s of [-1, 1]) for (const k of [5, 11, 17]) {
    const z = top - run * k, y = stairLine(z) + 1.62;
    if (y > 0.8) continue;
    at.box(s * (half - 0.03), y, z, 0.06, 0.1, 0.52, steel);
    at.box(s * (half - 0.055), y, z, 0.03, 0.07, 0.48, lamp);
  }
  at.box(0, -slab - 0.19, open - 0.06, 1.72, 0.26, 0.06, steel);
  at.mesh(new THREE.PlaneGeometry(1.66, 0.2075), STATION_SIGNS.guide(), 0, -slab - 0.19, open - 0.026);

  // Framed notices on the walls of the landing.
  const notice = (picture, w, h, x, y, z, turn) => {
    const sideways = turn !== 0;
    at.box(x, y, z, sideways ? 0.03 : w + 0.07, h + 0.07, sideways ? w + 0.07 : 0.03, steel);
    at.mesh(new THREE.PlaneGeometry(w, h), picture, x + Math.sin(turn) * 0.019, y, z + Math.cos(turn) * 0.019, [0, turn, 0]);
  };
  const middle = (foot + door) / 2, eye = floor + 1.62;
  notice(STATION_SIGNS.map(), 1.5, 1, half - 0.015, eye, middle - 0.1, -Math.PI / 2);
  notice(STATION_SIGNS.sea(), 0.72, 1.044, -half + 0.015, eye, middle + 0.4, Math.PI / 2);
  notice(STATION_SIGNS.spring(), 0.72, 1.044, -half + 0.015, eye, middle - 0.55, Math.PI / 2);

  // The wall of the ticket hall, open for a pair of sliding glass doors.
  const span = half - OPENING;
  for (const s of [-1, 1]) {
    const x = s * (OPENING + span / 2);
    at.box(x, (floor - slab) / 2, door, span, -slab - floor, 0.12, tile);
    at.box(x, floor + 0.09, door + 0.065, span, 0.18, 0.02, dark);
    at.box(x, floor + 0.71, door + 0.064, span, 0.5, 0.012, green);
    at.box(s * (OPENING + 0.02), floor + LINTEL / 2, door, 0.06, LINTEL, 0.18, steel);
    at.solid(x, door, span, 0.18, { height: -0.05 });
  }
  const over = floor + LINTEL;
  at.box(0, (over - slab) / 2, door, OPENING * 2, -slab - over, 0.12, tile);
  at.box(0, over + 0.035, door, OPENING * 2 + 0.12, 0.07, 0.18, steel);
  at.box(0, over + 0.22, door + 0.09, 1.4, 0.285, 0.06, steel);
  at.mesh(new THREE.PlaneGeometry(1.34, 0.26), STATION_SIGNS.name(), 0, over + 0.22, door + 0.124);

  // The ticket gates, seen through the glass.
  const gateZ = (door + back) / 2 - 0.1, plastic = glowing(0xd9d7cf, 'panel', 0.14), arrow = material(0x49e08a, { emissive: 0x2fd47a, emissiveIntensity: 1.1 });
  for (const [i, x] of [-1.2, -0.4, 0.4, 1.2].entries()) {
    at.box(x, floor + 0.47, gateZ, 0.2, 0.94, 1.1, plastic);
    at.box(x, floor + 0.96, gateZ, 0.22, 0.04, 1.14, dark);
    at.box(x, floor + 0.985, gateZ + 0.42, 0.13, 0.012, 0.16, i === 3 ? dark : arrow);
    at.box(x, floor + 0.7, gateZ + 0.556, 0.1, 0.1, 0.012, i === 3 ? material(0xe05a48, { emissive: 0xd8402c, emissiveIntensity: 1 }) : arrow);
    at.box(x, floor + 0.12, gateZ, 0.21, 0.1, 1.11, green);
    at.solid(x, gateZ, 0.22, 1.14, { height: floor + 1 });
  }
  at.box(0, (floor - slab) / 2, back + 0.05, wide, -slab - floor, 0.1, tile);
  at.box(0, floor + 0.71, back + 0.108, wide, 0.5, 0.012, green);
  at.box(0, floor + 0.1, back + 0.108, wide, 0.2, 0.024, dark);
  notice(STATION_SIGNS.name(), 1.5, 0.29, 0, floor + 1.7, back + 0.115, 0);
  at.solid(0, back + 0.05, wide, 0.1, { height: -0.05 });

  // The doors slide behind the wall. They stay out of static batching.
  const { x, z, yaw } = GATE_SITES.station;
  const root = new THREE.Group();
  root.position.set(x, floor, z);
  root.rotation.y = yaw;
  root.name = 'station-doors';
  kit.group.add(root);
  const glass = new THREE.MeshStandardMaterial({ color: 0xcfe8e2, transparent: true, opacity: 0.22, roughness: 0.08, metalness: 0.1 });
  const leaves = [-1, 1].map(s => {
    const leaf = new THREE.Group();
    leaf.userData.moving = true;
    root.add(leaf);
    const part = (px, y, w, h, d, mat) => { const made = new THREE.Mesh(bevelledBox(w, h, d), mat); made.position.set(px, y, door - 0.1); leaf.add(made); };
    for (const e of [-1, 1]) part(e * (OPENING / 2 - 0.025), LINTEL / 2, 0.05, LINTEL - 0.02, 0.04, steel);
    for (const y of [0.05, LINTEL - 0.04]) part(0, y, OPENING - 0.1, 0.08, 0.04, steel);
    part(0, LINTEL / 2 + 0.005, OPENING - 0.1, LINTEL - 0.17, 0.012, glass);
    part(0, 1.12, OPENING - 0.1, 0.06, 0.016, green);
    leaf.userData.side = s;
    return leaf;
  });
  const doors = easedDoor(0.9, share => {
    for (const leaf of leaves) leaf.position.x = leaf.userData.side * (OPENING / 2 + share * (OPENING - 0.03));
  });
  return { door: doors, night: share => { for (const [mat, glow] of lit) mat.emissiveIntensity = glow * (1.9 + share * 0.7); } };
}
