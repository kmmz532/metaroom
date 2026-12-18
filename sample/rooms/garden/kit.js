import * as THREE from 'three';

// Placement helpers in garden-local coordinates. Colliders and seats are
// reported in world coordinates for the walker and the seating plugin.
export function createKit(group, origin, materials) {
  const colliders = [];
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

  function mesh(geo, mat, x, y, z) {
    const object = new THREE.Mesh(geo, mat);
    object.position.set(x, y, z);
    group.add(object);
    return object;
  }
  const box = (x, y, z, w, h, d, mat) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
  const uvScale = new Map([[materials.grass, 0.8], [materials.stone, 1], [materials.wood, 0.5]]);
  function ground(x, z, w, d, mat, y) {
    const plane = new THREE.PlaneGeometry(w, d);
    const scale = uvScale.get(mat);
    if (scale) {
      const uv = plane.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w * scale, uv.getY(i) * d * scale);
    }
    mesh(plane, mat, x, y, z).rotation.x = -Math.PI / 2;
  }
  function solid(x, z, w, d, topY) {
    colliders.push({
      minX: origin.x + x - w / 2,
      maxX: origin.x + x + w / 2,
      minZ: origin.z + z - d / 2,
      maxZ: origin.z + z + d / 2,
      ...(topY === undefined ? {} : { topY })
    });
  }
  function seat(x, z, seatY, faceYaw, approachYaw, kind) {
    seats.push({ x: origin.x + x, wz: origin.z + z, seatY, faceYaw, ...(approachYaw === undefined ? {} : { approachYaw }), ...(kind ? { kind } : {}) });
  }
  return { group, colliders, seats, mesh, box, ground, solid, seat, ico, cylinder };
}

// Tile textured masonry boxes in proportion to their face dimensions.
export function tileBoxUV(object) {
  if (!object.material.map) return object;
  const { width: w, height: h, depth: d } = object.geometry.parameters;
  const uv = object.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4);
    uv.setXY(i, uv.getX(i) * (face < 2 ? d : w) / 2, uv.getY(i) * (face === 2 || face === 3 ? d : h) / 2);
  }
  return object;
}

// Reusable garden props. Each takes the kit and the material palette.
export function tree(kit, m, x, z, { height = 2.5, crown = 1.3, leaves = 0, lean = 0 } = {}) {
  kit.mesh(kit.cylinder(0.15, 0.24, height, 8), m.wood, x, height / 2, z);
  kit.mesh(kit.ico(crown, 1), m.leaves[leaves % 3], x, height + 0.6, z);
  kit.mesh(kit.ico(crown * 0.73, 1), m.leaves[(leaves + 1) % 3], x - lean * 0.5, height + 1.1, z + 0.25);
  kit.mesh(kit.ico(crown * 0.65, 1), m.leaves[(leaves + 2) % 3], x + lean * 0.35, height + 0.85, z - 0.65).scale.set(1.15, 0.85, 1);
  kit.solid(x, z, 0.5, 0.5);
}

export function lamp(kit, m, x, z) {
  kit.mesh(kit.cylinder(0.08, 0.12, 2.8, 8), m.metal, x, 1.4, z);
  kit.box(x, 2.85, z, 0.35, 0.4, 0.35, m.glow);
  kit.box(x, 3.09, z, 0.48, 0.08, 0.48, m.metal);
  kit.solid(x, z, 0.3, 0.3);
}

export function flowerBed(kit, m, x, z, { width = 4.4, depth = 1.7, columns = 6, rows = 2, offset = 0 } = {}) {
  const baseHeight = 0.34;
  const soilHeight = 0.05;
  const soilY = baseHeight + 0.01;
  const topY = soilY + soilHeight / 2;
  tileBoxUV(kit.box(x, baseHeight / 2, z, width, baseHeight, depth, m.planterEdge));
  kit.box(x, soilY, z, width - 0.25, soilHeight, depth - 0.2, m.soil);
  // Leaves and flowers yield to walkers; the masonry/soil is the physical obstacle.
  kit.solid(x, z, width, depth, topY);
  const spanX = columns > 1 ? width - 0.8 : 0;
  const stepX = spanX / Math.max(1, columns - 1);
  const stepZ = rows > 1 ? (depth - 0.94) / (rows - 1) : 0;
  for (let i = 0; i < columns * rows; i++) {
    const fx = x - spanX / 2 + (i % columns) * stepX;
    const fz = z - stepZ * (rows - 1) / 2 + Math.floor(i / columns) * stepZ;
    const color = THREE.MathUtils.euclideanModulo(i + offset, m.flowers.length);
    kit.mesh(kit.ico(0.23, 0), m.leaves[i % m.leaves.length], fx, topY + 0.115, fz);
    kit.mesh(kit.ico(0.11, 0), m.flowers[color], fx, topY + 0.335, fz);
  }
}

// A park bench along X or Z whose sitters face faceYaw; the backrest is behind them.
export function bench(kit, m, x, z, { length = 1.8, faceYaw = 0, seats = 2, spacing = 0.86, back = true, approachYaw } = {}) {
  const alongX = Math.abs(Math.sin(faceYaw)) < 0.5;
  const behind = alongX ? -Math.cos(faceYaw) : -Math.sin(faceYaw);
  const [w, d] = alongX ? [length, 0.65] : [0.65, length];
  const place = (along, across, y, sl, sh, sa, mat) => alongX
    ? kit.box(x + along, y, z + across, sl, sh, sa, mat)
    : kit.box(x + across, y, z + along, sa, sh, sl, mat);
  place(0, 0, 0.48, length, 0.12, 0.65, m.wood);
  if (back) place(0, behind * 0.28, 0.83, length, 0.48, 0.1, m.wood);
  for (const t of [-0.36, 0.36]) place(t * length, 0, 0.22, 0.09, 0.44, 0.48, m.metal);
  kit.solid(x, z, w, d);
  for (let i = 0; i < seats; i++) {
    const t = (i - (seats - 1) / 2) * spacing;
    const inset = back ? -behind * 0.08 : 0;
    kit.seat(alongX ? x + t : x + inset, alongX ? z + inset : z + t, 0.54, faceYaw, approachYaw, 'bench');
  }
}

export function shrub(kit, m, x, z, variant = 0) {
  kit.mesh(kit.ico(0.55, 1), m.leaves[variant % 3], x, 0.42, z).scale.set(1, 0.85, 1.35);
  kit.solid(x, z, 1.1, 1.4);
}

// A wooden notice board facing yaw (0 faces +Z) with a redrawable canvas face.
// paint(ctx, width, height) draws the face; the returned redraw(paint?) repaints it.
export function board(kit, m, x, z, { yaw = 0, width = 3, height = 2, pixels = 256, name = 'board', paint }) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * pixels);
  canvas.height = Math.round(height * pixels);
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const redraw = (next = paint) => {
    paint = next;
    paint(ctx, canvas.width, canvas.height);
    texture.needsUpdate = true;
  };
  redraw();
  const y = 0.55 + height / 2;
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  kit.box(x, y, z, width + 0.2, height + 0.2, 0.15, m.wood).rotation.y = yaw;
  const face = kit.mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture }), x + sin * 0.09, y, z + cos * 0.09);
  face.rotation.y = yaw;
  face.name = name;
  for (const t of [-1, 1]) {
    const dx = cos * t * (width / 2 - 0.25), dz = -sin * t * (width / 2 - 0.25);
    kit.box(x + dx, 0.5, z + dz, 0.15, 1, 0.2, m.metal).rotation.y = yaw;
  }
  const across = Math.abs(sin) > 0.5;
  kit.solid(x, z, across ? 0.3 : width + 0.2, across ? width + 0.2 : 0.3);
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
