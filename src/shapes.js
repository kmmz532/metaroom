// Shared shapes for furniture: boxes with bevelled edges, cushions and turned profiles.
import * as THREE from 'three';

// For the 24 vertices of a BoxGeometry: the quads along its 12 edges and the triangles at its 8 corners.
const bevelIndex = (() => {
  const box = new THREE.BoxGeometry(2, 2, 2);
  const read = (attribute) => Array.from({ length: 24 }, (_, i) => new THREE.Vector3().fromBufferAttribute(attribute, i));
  const corners = read(box.attributes.position), normals = read(box.attributes.normal);
  const index = [...box.index.array];
  const add = (a, b, c) => {
    const out = new THREE.Vector3().add(normals[a]).add(normals[b]).add(normals[c]);
    const inset = (i) => corners[i].clone().addScaledVector(corners[i].clone().sub(normals[i]), -0.1);
    const [p, q, r] = [inset(a), inset(b), inset(c)];
    const front = q.sub(p).cross(r.sub(p)).dot(out) > 0;
    index.push(a, front ? b : c, front ? c : b);
  };
  for (let a = 0; a < 24; a++)
    for (let b = a + 1; b < 24; b++) {
      if (!corners[a].equals(corners[b])) continue;
      for (let c = b + 1; c < 24; c++) if (corners[c].equals(corners[a])) add(a, b, c);
      // The other end of the edge that these two faces share.
      const along = new THREE.Vector3().crossVectors(normals[a], normals[b]);
      if (along.dot(corners[a]) > 0) continue;
      const end = (n) => corners.findIndex((p, i) => normals[i].equals(n) && p.distanceTo(corners[a]) === 2 && Math.abs(p.clone().sub(corners[a]).dot(along)) === 2);
      const a2 = end(normals[a]), b2 = end(normals[b]);
      add(a, b, a2);
      add(b, a2, b2);
    }
  return index;
})();

// A box whose edges are cut back by `bevel`. It keeps the 24 vertices, normals and UVs of BoxGeometry,
// so the light rolls over the edges without more vertices.
export function bevelledBox(width, height, depth, bevel = 0.012) {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  const cut = Math.min(bevel, Math.min(width, height, depth) * 0.22);
  const { position, normal } = geometry.attributes;
  for (let i = 0; i < position.count; i++)
    for (const axis of ['X', 'Y', 'Z']) {
      const value = position[`get${axis}`](i);
      if (!normal[`get${axis}`](i)) position[`set${axis}`](i, value - Math.sign(value) * cut);
    }
  geometry.setIndex(bevelIndex);
  return geometry;
}

// A padded cushion: rounded edges and faces that swell by `crown` towards the middle.
// The crown rises on the two faces across the thinnest side. UVs are in metres.
export function cushionGeometry(width, height, depth, { radius = 0.04, crown = 0.02, segments = 8 } = {}) {
  const size = [width, height, depth];
  const thin = size.indexOf(Math.min(...size));
  const across = [0, 1, 2].filter((axis) => axis !== thin);
  const count = size.map((_, axis) => (axis === thin ? 4 : segments));
  const geometry = new THREE.BoxGeometry(2, 2, 2, ...count);
  geometry.userData.metricUV = true;
  const { position, normal, uv } = geometry.attributes;
  const r = Math.min(radius, size[thin] / 2);
  const p = [0, 0, 0], n = [0, 0, 0];
  for (let i = 0; i < position.count; i++) {
    const face = [normal.getX(i), normal.getY(i), normal.getZ(i)].findIndex((v) => Math.abs(v) > 0.5);
    // Samples gather near the edges, where the surface bends.
    const unit = [position.getX(i), position.getY(i), position.getZ(i)].map((v) => Math.sin((v * Math.PI) / 2));
    const inner = unit.map((v, axis) => THREE.MathUtils.clamp((v * size[axis]) / 2, r - size[axis] / 2, size[axis] / 2 - r));
    let length = 0;
    for (let axis = 0; axis < 3; axis++) {
      n[axis] = (unit[axis] * size[axis]) / 2 - inner[axis];
      length += n[axis] ** 2;
    }
    length = Math.sqrt(length) || 1;
    for (let axis = 0; axis < 3; axis++) {
      n[axis] /= length;
      p[axis] = inner[axis] + n[axis] * r;
    }
    const [a, b] = across;
    const swell = (1 - unit[a] ** 2) * (1 - unit[b] ** 2);
    const side = n[thin];
    p[thin] += crown * swell * side;
    n[a] += ((4 * crown * unit[a] * (1 - unit[b] ** 2)) / size[a]) * Math.abs(side);
    n[b] += ((4 * crown * unit[b] * (1 - unit[a] ** 2)) / size[b]) * Math.abs(side);
    const scale = 1 / Math.hypot(...n);
    position.setXYZ(i, ...p);
    normal.setXYZ(i, n[0] * scale, n[1] * scale, n[2] * scale);
    uv.setXY(i, p[face === 0 ? 2 : 0], p[face === 1 ? 2 : 1]);
  }
  return geometry;
}

// A profile of [radius, y] points turned around the Y axis. Repeat a point for a crisp edge.
export const turnedGeometry = (profile, segments = 16) =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
