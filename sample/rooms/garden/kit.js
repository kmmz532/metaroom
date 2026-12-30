import * as THREE from 'three';
import { restoreCanvasDrawing } from 'metaroom/canvas-texture.js';
import { seededRandom } from 'metaroom/procedural-texture.js';
import { bevelledBox } from 'metaroom/shapes.js';
import { surfaceUV } from 'metaroom/surfaces.js';
import { clumpCentres, flowerClump, foliageGeometry } from './plants.js';

// Placement helpers in garden-local coordinates. Colliders and seats are
// reported in world coordinates for the walker and the seating plugin.
export function createKit(group, origin, materials) {
  const colliders = [];
  const details = [];
  const seats = [];
  const shared = new Map();
  // Identical props reuse one geometry; static batching copies it anyway.
  const geometry = (key, make) => {
    if (!shared.has(key)) shared.set(key, make());
    return shared.get(key);
  };
  const ico = (radius, detail) => geometry('ico:' + radius + ':' + detail, () => new THREE.IcosahedronGeometry(radius, detail));
  const cylinder = (top, bottom, height, segments) =>
    geometry('cyl:' + [top, bottom, height, segments], () => new THREE.CylinderGeometry(top, bottom, height, segments));

  // UVs depend on the surface (../surfaces.js), so each kind has its own copy of a shared geometry.
  const fitted = new WeakMap();
  function fit(geo, mat) {
    const kind = mat.userData.surface?.kind;
    if (!kind) return geo;
    if (!fitted.has(geo)) fitted.set(geo, new Map());
    const copies = fitted.get(geo);
    if (!copies.has(kind)) copies.set(kind, surfaceUV(geo.clone(), mat));
    return copies.get(kind);
  }

  function mesh(geo, mat, x, y, z) {
    const object = new THREE.Mesh(fit(geo, mat), mat);
    object.position.set(x, y, z);
    group.add(object);
    return object;
  }
  const box = (x, y, z, w, h, d, mat) => mesh(bevelledBox(w, h, d), mat, x, y, z);
  const uvScale = new Map([[materials.grass, 0.8], [materials.stone, 1]]);
  // The pattern follows garden coordinates, so neighbouring pieces continue it.
  function ground(x, z, w, d, mat, y) {
    const plane = new THREE.PlaneGeometry(w, d);
    const scale = uvScale.get(mat);
    if (scale) {
      const uv = plane.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + (uv.getX(i) - 0.5) * w) * scale, ((uv.getY(i) - 0.5) * d - z) * scale);
    }
    mesh(plane, mat, x, y, z).rotation.x = -Math.PI / 2;
  }
  // Shapes follow the visible object: boxes and upright cylinders (see metaroom/physics/collision.js).
  // extent: { topY, height, minY }; topY marks a surface visitors can stand on.
  const footprint = (x, z, w, d, extent) => ({
    minX: origin.x + x - w / 2,
    maxX: origin.x + x + w / 2,
    minZ: origin.z + z - d / 2,
    maxZ: origin.z + z + d / 2,
    ...extent
  });
  const solid = (x, z, w, d, extent) => colliders.push(footprint(x, z, w, d, extent));
  const round = (x, z, radius, extent) => colliders.push({ ...footprint(x, z, radius * 2, radius * 2, extent), round: true });
  // Parts that only thrown objects can hit: overhead beams, and legs below a larger solid.
  const detail = (x, z, w, d, extent) => details.push(footprint(x, z, w, d, extent));
  function seat(x, z, seatY, faceYaw, approachYaw, kind, extra) {
    seats.push({ x: origin.x + x, wz: origin.z + z, seatY, faceYaw, ...(approachYaw === undefined ? {} : { approachYaw }), ...(kind ? { kind } : {}), ...extra });
  }
  return { group, colliders, details, seats, mesh, box, ground, solid, round, detail, seat, geometry, ico, cylinder };
}

// Tile textured masonry boxes in proportion to their face dimensions.
// Surfaces are fitted by the kit, and a pane shows its whole picture.
export function tileBoxUV(object) {
  if (!object.material.map || object.material.userData.surface || object.material.userData.pane) return object;
  const { width: w, height: h, depth: d } = object.geometry.parameters;
  const uv = object.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4);
    uv.setXY(i, uv.getX(i) * (face < 2 ? d : w) / 2, uv.getY(i) * (face === 2 || face === 3 ? d : h) / 2);
  }
  return object;
}

// A leafy volume: an opaque core that closes the gaps, covered with leaf cards.
export function foliage(kit, m, x, y, z, radius, { leaves = 0, squash = 1, cards = 30, variant = 0 } = {}) {
  const i = leaves % m.leaves.length;
  const yaw = variant * 2.1 + x;
  const add = (geometry, mat, size) => {
    const part = kit.mesh(geometry, mat, x, y, z);
    part.scale.set(size, size * squash, size);
    part.rotation.y = yaw;
  };
  add(kit.geometry('foliage:' + cards + ':' + variant, () => foliageGeometry({ cards, seed: variant + 1 })), m.leaves[i], radius);
  if (m.leafCores) add(kit.ico(1, 1), m.leafCores[i], radius * 0.8);
}

// Reusable garden props. Each takes the kit and the material palette.
// A tree with a flared trunk, branches and a crown of several leafy volumes.
export function tree(kit, m, x, z, { height = 2.5, crown = 1.3, leaves = 0, lean = 0 } = {}) {
  const random = seededRandom(Math.round(Math.abs(x * 137 + z * 291)) + 5);
  const base = 0.1 + height * 0.04;
  const trunk = kit.geometry('trunk', () => new THREE.LatheGeometry(
    [[1.45, 0], [1.12, 0.06], [0.95, 0.18], [0.8, 0.5], [0.68, 0.85], [0.6, 1.1]].map(([r, y]) => new THREE.Vector2(r, y)), 10));
  const stem = kit.mesh(trunk, m.bark, x, 0, z);
  stem.scale.set(base, height, base);
  stem.rotation.y = random() * 6;
  const centre = height + crown * 0.45;
  const spin = random() * Math.PI * 2;
  const from = new THREE.Vector3(x, height * 0.82, z), to = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const lobes = 5;
  for (let i = 0; i < lobes; i++) {
    const angle = spin + (i / lobes) * Math.PI * 2 + (random() - 0.5) * 0.4;
    const reach = crown * (0.5 + random() * 0.14);
    to.set(x + Math.cos(angle) * reach + lean * 0.3, centre + (random() - 0.35) * crown * 0.4, z + Math.sin(angle) * reach);
    foliage(kit, m, to.x, to.y, to.z, crown * (0.56 + random() * 0.12), { leaves: leaves + (i === 3 ? 1 : 0), squash: 0.85, variant: i % 3 });
    const branch = kit.mesh(kit.cylinder(0.35, 0.6, 1, 6), m.bark, (from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
    const direction = to.clone().sub(from);
    branch.scale.set(base * 0.7, direction.length(), base * 0.7);
    branch.quaternion.setFromUnitVectors(up, direction.normalize());
  }
  foliage(kit, m, x + lean * 0.4, centre + crown * 0.5, z, crown * 0.72, { leaves: leaves + 2, squash: 0.9, variant: 1 });
  kit.round(x, z, base * 1.12, { height: height * 1.1, minY: -0.1 });
}

export function shrub(kit, m, x, z, variant = 0) {
  foliage(kit, m, x, 0.4, z, 0.55, { leaves: variant, squash: 0.9, variant: variant % 3 });
  foliage(kit, m, x + 0.26, 0.28, z + 0.2, 0.36, { leaves: variant + 1, cards: 18, variant: 1 });
}

export function lamp(kit, m, x, z) {
  kit.mesh(kit.cylinder(0.13, 0.17, 0.12, 12), m.metal, x, 0.06, z);
  kit.mesh(kit.cylinder(0.075, 0.1, 0.3, 12), m.metal, x, 0.27, z);
  kit.mesh(kit.cylinder(0.045, 0.06, 2.3, 12), m.metal, x, 1.55, z);
  kit.mesh(kit.cylinder(0.13, 0.05, 0.1, 12), m.metal, x, 2.64, z);
  // A tapered square lantern: the glass, its four corner bars, the roof and a finial.
  const turned = (top, bottom, height, mat, y) => { kit.mesh(kit.cylinder(top, bottom, height, 4), mat, x, y, z).rotation.y = Math.PI / 4; };
  turned(0.2, 0.15, 0.36, m.glow, 2.87);
  turned(0.17, 0.17, 0.03, m.metal, 2.7);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      kit.box(x + sx * 0.125, 2.87, z + sz * 0.125, 0.022, 0.37, 0.022, m.metal).rotation.set(sz * 0.095, 0, -sx * 0.095);
    }
  }
  turned(0.05, 0.27, 0.16, m.metal, 3.13);
  kit.mesh(kit.ico(0.04, 1), m.metal, x, 3.24, z);
  kit.round(x, z, 0.17, { height: 0.12 });
  kit.round(x, z, 0.1, { height: 2.6 });
}

export function flowerBed(kit, m, x, z, { width = 4.4, depth = 1.7, columns = 6, rows = 2, offset = 0 } = {}) {
  const baseHeight = 0.34;
  const soilHeight = 0.05;
  const soilY = baseHeight + 0.01;
  const topY = soilY + soilHeight / 2;
  tileBoxUV(kit.box(x, baseHeight / 2, z, width, baseHeight, depth, m.planterEdge));
  kit.box(x, soilY, z, width - 0.25, soilHeight, depth - 0.2, m.soil);
  // Coping stones cap the masonry, just proud of the soil; a plinth course carries it.
  for (const side of [-1, 1]) {
    tileBoxUV(kit.box(x, baseHeight + 0.004, z + side * (depth / 2 - 0.06), width + 0.05, 0.07, 0.17, m.planterEdge));
    tileBoxUV(kit.box(x + side * (width / 2 - 0.06), baseHeight + 0.004, z, 0.17, 0.07, depth - 0.29, m.planterEdge));
    tileBoxUV(kit.box(x, 0.04, z + side * (depth / 2 + 0.005), width + 0.06, 0.08, 0.05, m.planterEdge));
    tileBoxUV(kit.box(x + side * (width / 2 + 0.005), 0.04, z, 0.05, 0.08, depth - 0.04, m.planterEdge));
  }
  // Leaves and flowers yield to walkers; the masonry/soil is the physical obstacle.
  kit.solid(x, z, width, depth, { topY });
  const spanX = columns > 1 ? width - 0.8 : 0;
  const stepX = spanX / Math.max(1, columns - 1);
  const stepZ = rows > 1 ? (depth - 0.94) / (rows - 1) : 0;
  for (let i = 0; i < columns * rows; i++) {
    const fx = x - spanX / 2 + (i % columns) * stepX;
    const fz = z - stepZ * (rows - 1) / 2 + Math.floor(i / columns) * stepZ;
    const color = THREE.MathUtils.euclideanModulo(i + offset, m.flowers.length);
    foliage(kit, m, fx, topY + 0.12, fz, 0.31, { leaves: i, squash: 0.7, cards: 16, variant: i % 3 });
    if (m.pollen) kit.mesh(kit.geometry('clump-centres', clumpCentres), m.pollen, fx, topY + 0.335, fz).rotation.y = i * 1.3;
    kit.mesh(kit.geometry('clump', flowerClump), m.flowers[color], fx, topY + 0.335, fz).rotation.y = i * 1.3;
  }
}

// A slatted park bench along X or Z whose sitters face faceYaw. Metal uprights behind
// the seat carry the back slats, so nothing floats.
export function bench(kit, m, x, z, { length = 1.8, faceYaw = 0, seats = 2, spacing = 0.86, back = true, approachYaw } = {}) {
  const alongX = Math.abs(Math.sin(faceYaw)) < 0.5;
  const behind = alongX ? -Math.cos(faceYaw) : -Math.sin(faceYaw);
  // across is measured from the middle of the seat towards the backrest.
  const at = (along, across) => alongX ? [x + along, z + behind * across] : [x + behind * across, z + along];
  const place = (along, across, y, sl, sh, sa, mat, tilt = 0) => {
    const [px, pz] = at(along, across);
    const part = alongX ? kit.box(px, y, pz, sl, sh, sa, mat) : kit.box(px, y, pz, sa, sh, sl, mat);
    if (tilt) part.rotation[alongX ? 'x' : 'z'] = (alongX ? behind : -behind) * tilt;
  };
  const shape = (add, along, across, sl, sa, extent) => add(...at(along, across), ...(alongX ? [sl, sa] : [sa, sl]), extent);
  const tilt = 0.16;
  for (let i = 0; i < 4; i++) place(0, -0.216 + i * 0.144, 0.44, length, 0.04, 0.13, m.wood);
  if (back) for (let i = 0; i < 3; i++) place(0, 0.27 + i * 0.026, 0.55 + i * 0.16, length, 0.145, 0.035, m.wood, tilt);
  for (const side of [-1, 1]) {
    const t = side * (length / 2 - 0.18);
    place(t, 0.02, 0.397, 0.06, 0.05, 0.58, m.metal);
    place(t, -0.23, 0.2, 0.06, 0.4, 0.06, m.metal);
    place(t, 0.23, 0.2, 0.06, 0.4, 0.06, m.metal);
    place(t, 0, 0.14, 0.04, 0.04, 0.44, m.metal);
    if (back) place(t, 0.318, 0.66, 0.06, 0.62, 0.045, m.metal, tilt);
    for (const across of [-0.23, 0.23]) shape(kit.detail, t, across, 0.06, 0.06, { height: 0.42 });
  }
  shape(kit.solid, 0, 0, length, 0.57, { minY: 0.37, topY: 0.46 });
  if (back) shape(kit.solid, 0, 0.32, length, 0.13, { minY: 0.37, height: 0.96 });
  for (let i = 0; i < seats; i++) {
    const [sx, sz] = at((i - (seats - 1) / 2) * spacing, back ? -0.05 : 0);
    kit.seat(sx, sz, 0.46, faceYaw, approachYaw, 'bench', { surface: 'wood' });
  }
}

// Two posts outside a panel of the given width, so they never cover its face.
export function panelPosts(kit, mat, x, z, { yaw = 0, width, height }) {
  for (const t of [-1, 1]) {
    const px = x + Math.cos(yaw) * t * (width / 2 + 0.05), pz = z - Math.sin(yaw) * t * (width / 2 + 0.05);
    kit.box(px, height / 2, pz, 0.12, height, 0.12, mat).rotation.y = yaw;
    kit.box(px, 0.03, pz, 0.24, 0.06, 0.24, mat).rotation.y = yaw;
    kit.solid(px, pz, 0.12, 0.12, { height });
  }
}

// The back of an upright panel facing yaw: a frame, a middle rail and studs over a recessed sheet.
// (x, y, z) is the panel's centre and depth its thickness.
export function panelBack(kit, { sheet, frame }, x, y, z, { yaw = 0, width, height, depth, stud = 0.9 }) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const part = (u, v, out, w, h, d, mat) => {
    const back = -(depth / 2 + out);
    kit.box(x + cos * u + sin * back, y + v, z - sin * u + cos * back, w, h, d, mat).rotation.y = yaw;
  };
  part(0, 0, 0.004, width - 0.04, height - 0.04, 0.016, sheet);
  for (const side of [-1, 1]) {
    part(0, side * (height / 2 - 0.05), 0.025, width, 0.1, 0.06, frame);
    part(side * (width / 2 - 0.05), 0, 0.025, 0.1, height - 0.2, 0.06, frame);
  }
  part(0, 0, 0.02, width - 0.2, 0.08, 0.05, frame);
  const bays = Math.max(1, Math.round(width / stud));
  for (let i = 1; i < bays; i++) part(-width / 2 + (i * width) / bays, 0, 0.016, 0.07, height - 0.2, 0.04, frame);
}

// A wooden notice board facing yaw (0 faces +Z) with a redrawable canvas face.
// paint(ctx, width, height) draws the face; the returned redraw(paint?) repaints it.
export function board(kit, m, x, z, { yaw = 0, width = 3, height = 2, pixels = 256, name = 'board', paint }) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * pixels);
  canvas.height = Math.round(height * pixels);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const redraw = (next = paint) => {
    paint = next;
    paint(ctx, canvas.width, canvas.height);
    texture.needsUpdate = true;
  };
  redraw();
  restoreCanvasDrawing(texture, redraw);
  const y = 0.55 + height / 2;
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  kit.box(x, y, z, width + 0.2, height + 0.2, 0.15, m.wood).rotation.y = yaw;
  panelBack(kit, { sheet: m.accent, frame: m.wood }, x, y, z, { yaw, width: width + 0.2, height: height + 0.2, depth: 0.15 });
  const face = kit.mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture }), x + sin * 0.09, y, z + cos * 0.09);
  face.rotation.y = yaw;
  face.name = name;
  panelPosts(kit, m.metal, x, z, { yaw, width: width + 0.2, height: 0.7 + height });
  kit.box(x, 0.73 + height, z, width + 0.56, 0.06, 0.3, m.wood).rotation.y = yaw;
  const across = Math.abs(sin) > 0.5;
  kit.solid(x, z, across ? 0.16 : width + 0.2, across ? width + 0.2 : 0.16, { minY: 0.45, height: 0.75 + height });
  return redraw;
}

// A text notice: a title and up to nine lines; returns draw(lines).
export function signboard(kit, m, x, z, title, lines, options = {}) {
  const paintRows = rows => (ctx, w, h) => {
    ctx.fillStyle = '#203c36';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f3e8ce';
    ctx.font = 'bold 42px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(title, 36, 65, w - 72);
    ctx.fillRect(36, 88, w - 72, 2);
    ctx.font = '30px sans-serif';
    rows.slice(0, 9).forEach((line, i) => ctx.fillText(line, 36, 135 + i * 40, w - 72));
  };
  const redraw = board(kit, m, x, z, { name: title, ...options, paint: paintRows(lines) });
  return rows => redraw(paintRows(rows));
}
