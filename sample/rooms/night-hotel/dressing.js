import * as THREE from 'three';

// Wall and ceiling fittings that give each room its character. They take no floor space and
// add no colliders, so routes, hiding places and puzzles stay as planned.
// kit: { box, turned, shape, painting } from index.js. Coordinates are the room's own, before its mirror.

// Picks up to `count` places along a wall, spread out and clear of what is already there.
// taken: [{ z, half }]; half: half the width of the new fitting.
export function freeSpots(depth, taken, half, count) {
  const spots = [], end = depth / 2 - half - .15;
  for (let i = 0; i < count; i++) {
    const ideal = -depth / 2 + depth * (i + .5) / count;
    let best = null;
    for (let offset = 0; offset <= depth / count / 2; offset += .1) {
      best = [ideal - offset, ideal + offset].find(z => Math.abs(z) <= end
        && taken.every(t => Math.abs(z - t.z) >= t.half + half) && spots.every(s => Math.abs(z - s) >= half * 2 + .6)) ?? null;
      if (best !== null) break;
    }
    if (best !== null) spots.push(best);
  }
  return spots;
}

// A fitting whose local +Z points away from its wall.
function mount(parent, x, y, z, yaw) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.y = yaw;
  parent.add(group);
  return group;
}

// A brass wall lamp. Its shade shares the room's bulb material, so it dims and flickers with the ceiling lamps.
export function sconce({ box, turned, shape }, parent, palette, bulb, x, y, z, yaw) {
  const at = mount(parent, x, y, z, yaw);
  box(at, palette.wood, 0, 0, .012, .15, .34, .024);
  box(at, palette.gold, 0, 0, .030, .10, .28, .016);
  shape(at, palette.gold, 'sconce-arm', () => new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, -.06, .03), new THREE.Vector3(0, -.15, .15), new THREE.Vector3(0, -.03, .15)), 12, .011, 8), 0, 0, 0);
  turned(at, palette.gold, 0, -.04, .15, 'sconce-cup', [[0, 0], [.03, 0], [.05, .02], [.054, .035], [.03, .035], [0, .035]], 18);
  turned(at, bulb, 0, -.005, .15, 'sconce-shade', [[.038, 0], [.052, .03], [.056, .07], [.046, .12], [.058, .155], [.054, .155], [.042, .12], [.03, .02]], 20);
}

// A plank crate with corner battens, a cross brace and stencilled-looking end cleats.
export function plankCrate({ box }, parent, palette, x, y, z, w, h, d) {
  const at = mount(parent, x, y, z, 0), batten = .05, thick = .02;
  box(at, palette.dark, 0, h / 2, 0, w - .06, h - .04, d - .06);
  const rows = Math.max(3, Math.round(h / .15)), pitch = h / rows;
  for (let i = 0; i < rows; i++) for (const side of [-1, 1]) {
    const py = pitch * (i + .5);
    box(at, palette.crate, 0, py, side * (d / 2 - .03), w - .02, pitch - .012, thick);
    box(at, palette.crate, side * (w / 2 - .03), py, 0, thick, pitch - .012, d - .04);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(at, palette.crateEdge, sx * (w / 2 - batten / 2), h / 2, sz * (d / 2 - .01), batten, h, thick);
    box(at, palette.crateEdge, sx * (w / 2 - .01), h / 2, sz * (d / 2 - batten / 2 - .02), thick, h, batten);
  }
  const length = Math.hypot(w - .1, h - .06), angle = Math.atan2(h - .06, w - .1);
  for (const side of [-1, 1]) box(at, palette.crateEdge, 0, h / 2, side * (d / 2 - .014), length, .055, .012).rotation.z = side * angle;
  const boards = Math.max(3, Math.round(d / .16)), step = d / boards;
  for (let i = 0; i < boards; i++) box(at, palette.crate, 0, h - .012, -d / 2 + step * (i + .5), w, .024, step - .008);
  return at;
}

function cylinder({ shape }, parent, material, radius, length, x, y, z, axis) {
  const mesh = shape(parent, material, `pipe:${radius},${length}`, () => new THREE.CylinderGeometry(radius, radius, length, 14), x, y, z);
  if (axis) mesh.rotation[axis] = Math.PI / 2;
  return mesh;
}

// Pipes along the top of a service wall, with a valve on each drop.
function pipework(kit, parent, palette, side, width, depth, drops) {
  const { box, shape, turned } = kit, wall = side * width / 2, inward = -side;
  const runs = [[.05, 2.46, palette.pipe], [.032, 2.585, palette.copper]];
  for (const [radius, y, material] of runs) {
    cylinder(kit, parent, material, radius, depth, wall + inward * .10, y, 0, 'x');
    for (let i = 0, n = Math.round(depth / 1.5); i < n; i++) {
      const z = -depth / 2 + depth * (i + .5) / n;
      box(parent, palette.dark, wall + inward * .05, y, z, .10, .03, .045);
      cylinder(kit, parent, palette.dark, radius + .010, .035, wall + inward * .10, y, z, 'x');
    }
  }
  for (const z of drops) {
    const at = mount(parent, wall, 0, z, -side * Math.PI / 2);
    cylinder(kit, at, palette.pipe, .035, 2.40, 0, 1.22, .10);
    for (const y of [.06, 2.40]) cylinder(kit, at, palette.dark, .055, .05, 0, y, .10);
    for (const y of [.62, 1.95]) box(at, palette.dark, 0, y, .05, .09, .03, .11);
    // Valve body, stem and a spoked hand wheel.
    cylinder(kit, at, palette.dark, .058, .14, 0, 1.30, .10);
    cylinder(kit, at, palette.gold, .014, .09, 0, 1.30, .19, 'x');
    shape(at, palette.valve, 'valve-wheel', () => new THREE.TorusGeometry(.085, .011, 8, 24), 0, 1.30, .225);
    for (const turn of [0, Math.PI / 3, -Math.PI / 3]) box(at, palette.valve, 0, 1.30, .225, .16, .014, .010).rotation.z = turn;
    // A pressure gauge on its own short branch.
    cylinder(kit, at, palette.gold, .010, .07, 0, 1.66, .16, 'x');
    turned(at, palette.gold, 0, 1.66, .18, 'gauge', [[0, 0], [.058, 0], [.064, .012], [.064, .032], [.054, .032], [.054, .024], [0, .024]], 24).rotation.x = Math.PI / 2;
    cylinder(kit, at, palette.paper, .053, .004, 0, 1.66, .2055, 'x');
    box(at, palette.valve, .012, 1.675, .210, .006, .048, .004).rotation.z = -.7;
  }
}

// Shallow switchgear: two louvred doors with dials, plainly different from the numbered controls.
function switchgear({ box, turned }, parent, palette, side, width, z) {
  const at = mount(parent, side * width / 2, 0, z, -side * Math.PI / 2);
  box(at, palette.cabinet, 0, 1.02, .08, 1.10, 1.90, .16);
  box(at, palette.dark, 0, .05, .09, 1.14, .10, .18);
  box(at, palette.dark, 0, 1.99, .09, 1.14, .05, .20);
  for (const dx of [-.27, .27]) {
    box(at, palette.cabinet, dx, 1.02, .168, .50, 1.74, .022);
    for (let i = 0; i < 6; i++) box(at, palette.dark, dx, .34 + i * .055, .182, .34, .020, .012);
    turned(at, palette.dark, dx, 1.62, .178, 'dial', [[0, 0], [.085, 0], [.085, .02], [.072, .02], [.072, .012], [0, .012]], 24).rotation.x = Math.PI / 2;
    box(at, palette.paper, dx, 1.62, .192, .10, .085, .004);
    box(at, palette.dark, dx + .010, 1.612, .196, .006, .06, .004).rotation.z = -.5;
    box(at, palette.gold, dx - Math.sign(dx) * .20, 1.06, .19, .022, .16, .028);
    box(at, palette.paper, dx, 1.40, .182, .20, .05, .006);
  }
  // Conduits up to the ceiling.
  for (const dx of [-.3, -.22, .3]) box(at, palette.pipe, dx, 2.40, .05, .035, .80, .035);
}

// Sheet-metal ducts under the ceiling, away from the lamps.
function ducts({ box }, roof, palette, width, depth) {
  for (const side of [-1, 1]) {
    const x = side * width * .30;
    box(roof, palette.pipe, x, 2.63, 0, .46, .26, depth - .1);
    for (let i = 0, n = Math.round(depth / 1.5); i <= n; i++) box(roof, palette.dark, x, 2.63, -depth / 2 + .1 + (depth - .2) * i / n, .50, .30, .035);
    for (const z of [-depth * .22, depth * .22]) {
      box(roof, palette.dark, x, 2.492, z, .36, .016, .50);
      for (let i = 0; i < 6; i++) box(roof, palette.pipe, x, 2.482, z - .19 + i * .076, .32, .010, .020);
    }
  }
}

// taken: { '-1': [...], '1': [...] }, what already hangs on or stands against each side wall.
export function dressRoom(kit, { layout, number, mirror, group, roof, sideWalls, palette, bulb, width, depth, taken }) {
  const service = ['storage', 'chase', 'finale'].includes(layout);
  if (service) {
    pipework(kit, sideWalls.get(-1), palette, -1, width, depth, freeSpots(depth, taken[-1], .22, layout === 'finale' ? 3 : 1));
    if (layout !== 'finale') return;
    for (const side of [-1, 1]) {
      const used = side < 0 ? [...taken[side], ...freeSpots(depth, taken[side], .22, 3).map(z => ({ z, half: .22 }))] : taken[side];
      for (const z of freeSpots(depth, used, .62, 2)) switchgear(kit, sideWalls.get(side), palette, side, width, z);
    }
    ducts(kit, roof, palette, width, depth);
    // Worn safety lines lead from the entrance to the last door.
    for (const side of [-1, 1]) for (let i = 0, n = Math.floor((depth - 1.2) / .9); i < n; i++)
      kit.box(group, palette.floorLine, side * 1.15, .003, -depth / 2 + .95 + i * .9, .075, .006, .66);
    return;
  }
  // One picture in each of the guest rooms off the passage.
  if (layout === 'corridor') {
    for (const side of [-1, 1]) for (const [i, z] of freeSpots(depth, taken[side], .55, 3).entries())
      kit.painting(sideWalls.get(side), palette, side * (width / 2 - .13), 1.68, z, side, number + i + side + 1, .84, mirror);
    return;
  }
  for (const side of [-1, 1]) for (const z of freeSpots(depth, taken[side], .16, Math.max(2, Math.round(depth / 4.5))))
    sconce(kit, sideWalls.get(side), palette, bulb, side * width / 2, 1.78, z, -side * Math.PI / 2);
}

// Open shelves or a closed cupboard that fills w × h × d exactly; the front faces +Z.
// Low ones read as an overturned chest, so their doors get a lid-like rail instead of knobs at hand height.
export function cupboard({ box, turned }, parent, palette, w, h, d, { open = false } = {}) {
  const side = .045, top = .05, foot = Math.min(.08, h * .12), inner = h - top - foot;
  box(parent, palette.trim, 0, h - top / 2, 0, w, top, d);
  box(parent, palette.gold, 0, h - top - .008, d / 2 - .012, w - .05, .010, .010);
  box(parent, palette.trim, 0, foot / 2, 0, w - .03, foot, d - .03);
  for (const s of [-1, 1]) {
    box(parent, palette.wood, s * (w / 2 - side / 2 - .012), foot + inner / 2, 0, side, inner, d - .03);
    if (h > .5) box(parent, palette.trim, s * (w / 2 - .008), foot + inner / 2, 0, .014, inner * .76, d * .66);
  }
  box(parent, palette.wood, 0, foot + inner / 2, -d / 2 + .03, w - .08, inner, .03);
  if (open) {
    const rows = Math.max(2, Math.round(inner / .34));
    for (let i = 0; i < rows; i++) box(parent, palette.wood, 0, foot + .012 + inner * i / rows, 0, w - .10, .028, d - .05);
    return;
  }
  const leaf = (w - .08) / 2;
  for (const s of [-1, 1]) {
    box(parent, palette.wood, s * (leaf / 2 + .003), foot + inner / 2, d / 2 - .035, leaf, inner - .02, .03);
    box(parent, palette.trim, s * leaf / 2, foot + inner / 2, d / 2 - .016, leaf * .78, inner * .78, .014);
    box(parent, palette.wood, s * leaf / 2, foot + inner / 2, d / 2 - .008, leaf * .62, inner * .62, .012);
    if (h > .5) turned(parent, palette.gold, s * .045, foot + inner * .55, d / 2 - .018, 'cupboard-knob', [[0, .032], [.012, .028], [.015, .018], [.006, .008], [.006, 0], [0, 0]], 12).rotation.x = Math.PI / 2;
  }
}
