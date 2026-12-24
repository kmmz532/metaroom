// Convex polygons on the XZ plane: the footprint of rotated boxes and upright prisms.
// A polygon is [[x, z], ...] in either winding. Nothing here knows about meshes or rendering.

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

export function polygonArea(polygon) {
  let twice = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    twice += a[0] * b[1] - b[0] * a[1];
  }
  return twice / 2;
}

// Calls visit(ax, az, bx, bz, nx, nz, length) for each side, with a unit normal pointing outwards.
function eachSide(polygon, visit) {
  const turn = polygonArea(polygon) < 0 ? -1 : 1;
  for (let i = 0; i < polygon.length; i++) {
    const [ax, az] = polygon[i], [bx, bz] = polygon[(i + 1) % polygon.length];
    const length = Math.hypot(bx - ax, bz - az);
    if (length > 0) visit(ax, az, bx, bz, (turn * (bz - az)) / length, (-turn * (bx - ax)) / length, length);
  }
}

// How a point relates to the outline.
//   gap: distance to the outline, negative inside
//   x, z: the closest point of the filled polygon (the point itself when inside)
//   nx, nz: the shortest way out
export function polygonContact(pos, polygon) {
  let side = -Infinity, sideX = 1, sideZ = 0;
  let nearest = Infinity, x = pos.x, z = pos.z;
  eachSide(polygon, (ax, az, bx, bz, nx, nz, length) => {
    const dx = pos.x - ax, dz = pos.z - az;
    const out = dx * nx + dz * nz;
    if (out > side) { side = out; sideX = nx; sideZ = nz; }
    const along = Math.min(1, Math.max(0, (dx * (bx - ax) + dz * (bz - az)) / (length * length)));
    const px = ax + (bx - ax) * along, pz = az + (bz - az) * along;
    const distance = Math.hypot(pos.x - px, pos.z - pz);
    if (distance < nearest) { nearest = distance; x = px; z = pz; }
  });
  if (side <= 0) return { gap: side, x: pos.x, z: pos.z, nx: sideX, nz: sideZ };
  if (nearest > 1e-9) return { gap: nearest, x, z, nx: (pos.x - x) / nearest, nz: (pos.z - z) / nearest };
  return { gap: nearest, x, z, nx: sideX, nz: sideZ };
}

// Open interval of a line's parameter inside the polygon, or null.
export function polygonInterval(x, z, dx, dz, polygon) {
  let start = -Infinity, end = Infinity, sides = 0;
  eachSide(polygon, (ax, az, bx, bz, nx, nz) => {
    sides++;
    const out = (x - ax) * nx + (z - az) * nz;
    const speed = dx * nx + dz * nz;
    if (speed === 0) { if (out >= 0) end = -Infinity; }
    else if (speed < 0) start = Math.max(start, -out / speed);
    else end = Math.min(end, -out / speed);
  });
  return sides && end > start ? [start, end] : null;
}

// Convex hull. Vertices closer than `tolerance` to each other or to the line
// between their neighbours are dropped, so rounding noise never makes a side.
export function convexHull(points, tolerance = 0) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const chain = [];
    for (const p of list) {
      while (chain.length > 1 && cross(chain.at(-2), chain.at(-1), p) <= 0) chain.pop();
      chain.push(p);
    }
    return chain.slice(0, -1);
  };
  const hull = sorted.length > 1 ? [...half(sorted), ...half(sorted.reverse())] : sorted;
  for (let i = 0; hull.length > 2 && i < hull.length;) {
    const before = hull.at(i - 1), after = hull[(i + 1) % hull.length], p = hull[i];
    const span = Math.hypot(after[0] - before[0], after[1] - before[1]);
    const near = Math.hypot(p[0] - before[0], p[1] - before[1]) <= tolerance;
    if (near || Math.abs(cross(before, after, p)) <= tolerance * span) {
      hull.splice(i, 1);
      i = Math.max(0, i - 1);
    } else i++;
  }
  return hull;
}

// The polygon with every side moved outwards. A rotated box stays a rotated box,
// and a line becomes a thin box.
export function growPolygon(polygon, margin) {
  let longest = 0, ux = 1, uz = 0;
  eachSide(polygon, (ax, az, bx, bz, nx, nz, length) => {
    if (length > longest) { longest = length; ux = (bx - ax) / length; uz = (bz - az) / length; }
  });
  const corners = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) =>
    [(a * ux - b * uz) * margin, (a * uz + b * ux) * margin]);
  return convexHull(polygon.flatMap(([x, z]) => corners.map(([cx, cz]) => [x + cx, z + cz])), margin * 1e-3);
}
