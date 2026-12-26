// 共通の床面・支持面問い合わせ。プレイヤー、NPC、インタラクションで同じ空間情報を使う。
//
// support 定義:
// { id, minX, maxX, minZ, maxZ, topY } または
// { id, contains(position), heightAt(position) }
//
import * as THREE from 'three';
import { coversXZ } from '../physics/collision.js';

// 既存の world.supports() の { minX, maxX, minZ, maxZ, topY } もそのまま利用できる。
const EPSILON = 1e-6;

function containsXZ(position, support, contactRadius = 0) {
  if (typeof support.contains === 'function') return Boolean(support.contains(position));
  if (!Number.isFinite(support.minX) || !Number.isFinite(support.maxX) ||
      !Number.isFinite(support.minZ) || !Number.isFinite(support.maxZ)) return false;
  const reach = typeof support.heightAt === 'function' ? 0 : contactRadius;
  if (support.round || support.polygon) return coversXZ(position, support, reach + EPSILON);
  if (reach === 0) {
    return position.x >= support.minX - EPSILON && position.x <= support.maxX + EPSILON &&
      position.z >= support.minZ - EPSILON && position.z <= support.maxZ + EPSILON;
  }
  const dx = Math.max(support.minX - position.x, 0, position.x - support.maxX);
  const dz = Math.max(support.minZ - position.z, 0, position.z - support.maxZ);
  const limit = reach + EPSILON;
  return dx * dx + dz * dz <= limit * limit;
}

function heightAt(position, support) {
  const value = typeof support.heightAt === 'function'
    ? support.heightAt(position)
    : support.topY;
  return Number.isFinite(value) ? value : null;
}

// topY を持つコライダーは乗れる面でもある。supports に自動で含める
// （同じ箱が両方に登録されていても重複させない）
export function withColliderSupports(supports, colliders) {
  const list = [...supports];
  const seen = new Set(list);
  for (const c of colliders)
    // 柔らかい判定（身体など）の上には乗れない
    if (c && c.mode !== 'soft' && Number.isFinite(c.topY) && !seen.has(c)) { seen.add(c); list.push(c); }
  return list;
}

export function createSpatialQuery({
  actor = null,
  supports = () => [],
  maxStepHeight = 0.12
} = {}) {
  function allSupports() {
    return supports?.() ?? [];
  }

  const targetPosition = new THREE.Vector3();

  function getSupportAt(position, {
    maxRise = maxStepHeight,
    maxDrop = Infinity,
    contactRadius = 0,
    preferredId = null
  } = {}) {
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y) || !Number.isFinite(position.z)) return null;
    const contact = Number.isFinite(contactRadius) ? Math.max(0, contactRadius) : 0;
    let best = null;
    let bestY = -Infinity;
    for (const support of allSupports()) {
      if (!support || !containsXZ(position, support, contact)) continue;
      const y = heightAt(position, support);
      if (y === null || y > position.y + maxRise + EPSILON || y < position.y - maxDrop - EPSILON) continue;
      if (preferredId !== null && support.id === preferredId) return { support, id: support.id ?? null, y };
      if (y > bestY) {
        best = { support, id: support.id ?? null, levelId: support.levelId ?? null, y };
        bestY = y;
      }
    }
    return best;
  }

  function getCurrentSupport(options) {
    return getSupportAt(actor?.position, options);
  }

  function getSupportHeight(position, maxRise = maxStepHeight, contactRadius = 0) {
    return getSupportAt(position, { maxRise, contactRadius })?.y ?? 0;
  }

  function isSameSupport(a, b, {
    verticalTolerance = 0.12,
    maxRise = verticalTolerance,
    maxDrop = verticalTolerance
  } = {}) {
    const left = getSupportAt(a, { maxRise, maxDrop });
    const right = getSupportAt(b, { maxRise, maxDrop });
    if (!left || !right) return false;
    if (left.id !== null && right.id !== null) return left.id === right.id ||
      (left.levelId !== null && right.levelId !== null && left.levelId === right.levelId);
    return left.support === right.support || Math.abs(left.y - right.y) <= verticalTolerance;
  }

  function canReach(target, {
    horizontalRange = 1.5,
    verticalRange = 1.1,
    requireSameSupport = true
  } = {}) {
    const origin = actor?.position;
    const point = target?.getWorldPosition
      ? target.getWorldPosition(targetPosition)
      : target?.position ?? target;
    if (!origin || !point || ![point.x, point.y, point.z].every(Number.isFinite)) return false;
    if (Math.hypot(point.x - origin.x, point.z - origin.z) > horizontalRange) return false;
    if (Math.abs(point.y - origin.y) > verticalRange) return false;
    return !requireSameSupport || isSameSupport(origin, point, { verticalTolerance: 0.12, maxRise: verticalRange, maxDrop: verticalRange });
  }

  function canReachSeat(seat, {
    horizontalRange = 0.9,
    maxSeatRise = 1.1,
    minSeatRise = 0.15
  } = {}) {
    if (!seat || !actor?.position) return false;
    const x = seat.x ?? seat.position?.x;
    const z = seat.wz ?? seat.z ?? seat.position?.z;
    const seatY = seat.seatY ?? seat.position?.y;
    if (![x, z, seatY].every(Number.isFinite)) return false;
    const origin = actor.position;
    const rise = seatY - origin.y;
    if (rise < minSeatRise || rise > maxSeatRise) return false;
    if (Math.hypot(x - origin.x, z - origin.z) > horizontalRange) return false;

    const current = getSupportAt(origin, { maxRise: 0.12, maxDrop: 0.35 });
    if (current && seat.supportId !== undefined && seat.supportId !== null) return current.id === seat.supportId;
    // 椅子が立っている床。指定がなければ座面の下で最も高い面とする（座面の高さは椅子ごとに異なるため、決まった高さを引いて求めない）
    const floorY = [seat.floorY, seat.supportY].find(Number.isFinite) ??
      (Number.isFinite(seat.cushionHeight) ? seatY - seat.cushionHeight : undefined);
    const target = floorY === undefined
      ? getSupportAt({ x, y: seatY - minSeatRise, z }, { maxRise: 0, maxDrop: maxSeatRise })
      : getSupportAt({ x, y: floorY + 0.02, z }, { maxRise: 0.12, maxDrop: 0.12 });
    // 床面メタデータがある場合は面の同一性を優先し、なければ高さの差で判定する
    if (current && target) {
      if (current.id !== null && target.id !== null) return current.id === target.id ||
        (current.levelId !== null && target.levelId !== null && current.levelId === target.levelId);
      return current.support === target.support || Math.abs(current.y - target.y) <= 0.12;
    }
    return floorY === undefined || Math.abs((current?.y ?? origin.y) - floorY) <= 0.12;
  }

  return {
    getSupportAt,
    getCurrentSupport,
    getSupportHeight,
    isSameSupport,
    canReach,
    canReachSeat
  };
}
