import { polygonContact } from './polygon.js';

// Collision primitives shared by movement, navigation and thrown objects.
//
// A collider is { minX, maxX, minZ, maxZ } in world space, plus optionally:
//   round: the footprint is the circle inscribed in the (square) box, not the box itself
//   inner: with round, the radius of an open middle, as in the rim of a basin
//   polygon: the footprint is this convex polygon [[x, z], ...], within the box (which must enclose it)
//   topY: the height an actor can stand on
//   height: the physical top, for objects that can fly over (defaults to topY; omitted means endless)
//   minY: the physical bottom, for objects that can pass below (defaults to endless)
//   blocksInteraction: false excludes the collider from interaction occlusion, not movement
//   mode: 'hard' (default; fully blocks) or 'soft' (yields: the actor is pushed
//     back only partway and can squeeze past; see resolveColliderXZ)
//   softness: for mode 'soft', 0..1, how much it yields (default 0.5).
//     Higher is softer. push(dx, dz): optional, called with the share of the
//     correction the collider's owner takes by moving away (a body being pushed).
export const circleOf = (box) => ({
  x: (box.minX + box.maxX) / 2,
  z: (box.minZ + box.maxZ) / 2,
  r: (box.maxX - box.minX) / 2,
  inner: box.inner ?? 0
});
export const colliderBottom = (box) => box.minY ?? -Infinity;
export const colliderTop = (box) => box.height ?? box.topY ?? Infinity;
// Distance from the centre, and whether the open middle is the nearer way out of the rim.
function rimSide(pos, c) {
  const distance = Math.hypot(pos.x - c.x, pos.z - c.z);
  return { distance, inward: c.inner > 0 && distance < (c.inner + c.r) / 2 };
}

// Is the point over the footprint, grown by `grow`?
export function coversXZ(pos, box, grow = 0) {
  if (pos.x < box.minX - grow || pos.x > box.maxX + grow || pos.z < box.minZ - grow || pos.z > box.maxZ + grow) return false;
  if (box.polygon) return polygonContact(pos, box.polygon).gap <= grow;
  if (!box.round) return true;
  const c = circleOf(box), { distance } = rimSide(pos, c);
  return distance <= c.r + grow && distance >= c.inner - grow;
}

export function overlapsBoxXZ(pos, box, radius) {
  const inside = pos.x > box.minX - radius && pos.x < box.maxX + radius &&
    pos.z > box.minZ - radius && pos.z < box.maxZ + radius;
  if (inside && box.polygon) return polygonContact(pos, box.polygon).gap < radius;
  if (!inside || !box.round) return inside;
  const c = circleOf(box);
  const { distance } = rimSide(pos, c);
  return distance < c.r + radius && distance > c.inner - radius;
}

export function resolveBoxXZ(pos, box, radius) {
  if (box.polygon) {
    if (!overlapsBoxXZ(pos, box, radius)) return false;
    const { gap, nx, nz } = polygonContact(pos, box.polygon);
    pos.x += nx * (radius - gap + 1e-9);
    pos.z += nz * (radius - gap + 1e-9);
    return true;
  }
  if (box.round) {
    const c = circleOf(box);
    const dx = pos.x - c.x, dz = pos.z - c.z;
    const { distance, inward } = rimSide(pos, c);
    if (distance >= c.r + radius || distance <= c.inner - radius) return false;
    // An actor wider than the open middle can only leave outwards.
    const within = inward && c.inner > radius;
    const reach = within ? c.inner - radius : c.r + radius;
    // A hair beyond the surface, so rounding never leaves the actor inside.
    const scale = distance > 1e-9 ? (reach + (within ? -1e-9 : 1e-9)) / distance : 0;
    pos.x = scale ? c.x + dx * scale : c.x + reach + 1e-9;
    pos.z = scale ? c.z + dz * scale : c.z;
    return true;
  }
  const left = pos.x + radius - box.minX;
  const right = box.maxX - (pos.x - radius);
  const back = pos.z + radius - box.minZ;
  const front = box.maxZ - (pos.z - radius);
  const depth = Math.min(left, right, back, front);
  if (depth <= 0) return false;
  if (depth === left) pos.x = box.minX - radius;
  else if (depth === right) pos.x = box.maxX + radius;
  else if (depth === back) pos.z = box.minZ - radius;
  else pos.z = box.maxZ + radius;
  return true;
}

export const COLLIDER_MODES = ['soft', 'hard', 'none'];

// 当たり判定の指定をそろえる。'soft' | 'hard' | 'none' | false（なし）|
// { mode, radius, height, softness, top, size } を受け、知らない指定は理由付きエラー。
// 戻り値は { mode, radius?, height?, softness?, top?, size? }（mode 'none' は判定なし）
export function normalizeColliderSpec(value, label = 'collider', defaults = {}) {
  if (value === undefined || value === null) return { ...defaults };
  if (value === false) return { ...defaults, mode: 'none' };
  const spec = typeof value === 'string' ? { mode: value } : value;
  if (!spec || typeof spec !== 'object' || Array.isArray(spec))
    throw new Error(`${label}: 'soft'・'hard'・'none'・false・{ mode, radius, height, softness } のどれかで指定してください`);
  const known = new Set(['mode', 'radius', 'height', 'softness', 'top', 'size']);
  const unknown = Object.keys(spec).filter((key) => !known.has(key));
  if (unknown.length)
    throw new Error(`${label}: 知らない項目 ${unknown.join('・')}（使えるのは mode・radius・height・softness・top・size）`);
  const mode = spec.mode ?? defaults.mode ?? 'hard';
  if (!COLLIDER_MODES.includes(mode))
    throw new Error(`${label}: mode は 'soft'・'hard'・'none' のどれかで指定してください（${mode}）`);
  const out = { ...defaults, ...spec, mode };
  for (const key of ['radius', 'height']) {
    if (out[key] !== undefined && !(Number.isFinite(out[key]) && out[key] > 0))
      throw new Error(`${label}: ${key} は 0 より大きい数で指定してください（${out[key]}）`);
  }
  if (out.softness !== undefined && !(Number.isFinite(out.softness) && out.softness >= 0 && out.softness <= 1))
    throw new Error(`${label}: softness は 0〜1 の数で指定してください（${out.softness}）`);
  if (out.size !== undefined) {
    const size = Array.isArray(out.size) ? out.size : [out.size?.x, out.size?.z];
    if (size.length !== 2 || !size.every((v) => Number.isFinite(v) && v > 0))
      throw new Error(`${label}: size は [横, 奥行き] の数で指定してください`);
    out.size = size;
  }
  if (out.top !== undefined) out.top = Boolean(out.top);
  return out;
}

// 判定1つ分を解く。hard はめり込みを全部押し戻す。soft は押し戻しの一部だけを
// 受け持ち（残りは重なったまま）、相手が push を持てば相手も反対へ動く。
// だから柔らかい物・身体は、押し合ってすり抜けられる。
export function resolveColliderXZ(pos, box, radius) {
  if (box.mode !== 'soft') return resolveBoxXZ(pos, box, radius);
  const beforeX = pos.x, beforeZ = pos.z;
  if (!resolveBoxXZ(pos, box, radius)) return false;
  const softness = Math.min(1, Math.max(0, box.softness ?? 0.5));
  const correctionX = pos.x - beforeX, correctionZ = pos.z - beforeZ;
  pos.x = beforeX + correctionX * (1 - softness);
  pos.z = beforeZ + correctionZ * (1 - softness);
  // 相手が動ける身体・物なら、残りの分だけ反対方向へ押される
  box.push?.(-correctionX * softness, -correctionZ * softness);
  return true;
}

// Push a sphere out of a collider's solid shape (a box, or an upright cylinder or prism).
// Returns the contact normal { x, y, z }, or null when they do not touch.
export function resolveSphere(pos, radius, box) {
  if (!overlapsBoxXZ(pos, box, radius)) return null;
  const bottom = colliderBottom(box);
  const top = colliderTop(box);
  if (pos.y - radius >= top || pos.y + radius <= bottom) return null;
  let x, z, sideX, sideZ, sideDepth;
  if (box.polygon) {
    const contact = polygonContact(pos, box.polygon);
    ({ x, z, nx: sideX, nz: sideZ } = contact);
    sideDepth = -contact.gap;
  } else if (box.round) {
    const c = circleOf(box);
    const dx = pos.x - c.x, dz = pos.z - c.z;
    const { distance, inward } = rimSide(pos, c);
    const outX = distance > 1e-9 ? dx / distance : 1, outZ = distance > 1e-9 ? dz / distance : 0;
    const reach = Math.max(c.inner, Math.min(distance, c.r));
    x = c.x + outX * reach;
    z = c.z + outZ * reach;
    sideX = inward ? -outX : outX;
    sideZ = inward ? -outZ : outZ;
    sideDepth = inward ? distance - c.inner : c.r - distance;
  } else {
    x = Math.min(box.maxX, Math.max(box.minX, pos.x));
    z = Math.min(box.maxZ, Math.max(box.minZ, pos.z));
    const exits = [[pos.x - box.minX, -1, 0], [box.maxX - pos.x, 1, 0], [pos.z - box.minZ, 0, -1], [box.maxZ - pos.z, 0, 1]];
    [sideDepth, sideX, sideZ] = exits.reduce((best, exit) => (exit[0] < best[0] ? exit : best));
  }
  const y = Math.min(top, Math.max(bottom, pos.y));
  const inside = sideDepth > 0 && y === pos.y;
  let normal, push;
  if (inside) {
    // The centre is within the shape: leave through the nearest face.
    const up = top - pos.y, down = pos.y - bottom;
    const depth = Math.min(sideDepth, up, down);
    normal = depth === sideDepth ? { x: sideX, y: 0, z: sideZ } : { x: 0, y: depth === up ? 1 : -1, z: 0 };
    push = depth + radius;
  } else {
    const dx = pos.x - x, dy = pos.y - y, dz = pos.z - z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance >= radius) return null;
    normal = distance > 1e-9 ? { x: dx / distance, y: dy / distance, z: dz / distance } : { x: sideX, y: 0, z: sideZ };
    push = radius - distance;
  }
  pos.x += normal.x * push;
  pos.y += normal.y * push;
  pos.z += normal.z * push;
  return normal;
}

// Inclusive bounds for an actor center; callers choose any required inset.
export function withinBoundsXZ(pos, bounds) {
  return pos.x >= bounds.minX && pos.x <= bounds.maxX && pos.z >= bounds.minZ && pos.z <= bounds.maxZ;
}
