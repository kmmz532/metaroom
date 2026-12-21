// 共通の床面・支持面問い合わせ。プレイヤー、NPC、インタラクションで同じ空間情報を使う。
//
// Surface 定義:
// { id, minX, maxX, minZ, maxZ, topY } または
// { id, contains(position), heightAt(position) }
//
import * as THREE from 'three';
import { coversXZ } from '../physics/collision.js';

// 既存の world.supports() の { minX, maxX, minZ, maxZ, topY } もそのまま利用できる。
// surfaces が未定義の場合は supports を床面として扱う。
const EPSILON = 1e-6;

function containsXZ(position, surface, contactRadius = 0) {
  if (typeof surface.contains === 'function') return Boolean(surface.contains(position));
  if (!Number.isFinite(surface.minX) || !Number.isFinite(surface.maxX) ||
      !Number.isFinite(surface.minZ) || !Number.isFinite(surface.maxZ)) return false;
  const reach = typeof surface.heightAt === 'function' ? 0 : contactRadius;
  if (surface.round) return coversXZ(position, surface, reach + EPSILON);
  if (reach === 0) {
    return position.x >= surface.minX - EPSILON && position.x <= surface.maxX + EPSILON &&
      position.z >= surface.minZ - EPSILON && position.z <= surface.maxZ + EPSILON;
  }
  const dx = Math.max(surface.minX - position.x, 0, position.x - surface.maxX);
  const dz = Math.max(surface.minZ - position.z, 0, position.z - surface.maxZ);
  const limit = reach + EPSILON;
  return dx * dx + dz * dz <= limit * limit;
}

function heightAt(position, surface) {
  const value = typeof surface.heightAt === 'function'
    ? surface.heightAt(position)
    : surface.topY;
  return Number.isFinite(value) ? value : null;
}

export function createSpatialQuery({
  actor = null,
  surfaces = () => [],
  supports = () => [],
  maxStepHeight = 0.12
} = {}) {
  function allSurfaces() {
    const declared = surfaces?.() ?? [];
    const legacy = supports?.() ?? [];
    return declared.length ? [...legacy, ...declared] : legacy;
  }

  const targetPosition = new THREE.Vector3();

  function getSurfaceAt(position, {
    maxRise = maxStepHeight,
    maxDrop = Infinity,
    contactRadius = 0,
    preferredId = null
  } = {}) {
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y) || !Number.isFinite(position.z)) return null;
    const contact = Number.isFinite(contactRadius) ? Math.max(0, contactRadius) : 0;
    let best = null;
    let bestY = -Infinity;
    for (const surface of allSurfaces()) {
      if (!surface || !containsXZ(position, surface, contact)) continue;
      const y = heightAt(position, surface);
      if (y === null || y > position.y + maxRise + EPSILON || y < position.y - maxDrop - EPSILON) continue;
      if (preferredId !== null && surface.id === preferredId) return { surface, id: surface.id ?? null, y };
      if (y > bestY) {
        best = { surface, id: surface.id ?? null, levelId: surface.levelId ?? null, y };
        bestY = y;
      }
    }
    return best;
  }

  function getCurrentSurface(options) {
    return getSurfaceAt(actor?.position, options);
  }

  function getSupportHeight(position, maxRise = maxStepHeight, contactRadius = 0) {
    return getSurfaceAt(position, { maxRise, contactRadius })?.y ?? 0;
  }

  function isSameSurface(a, b, {
    verticalTolerance = 0.12,
    maxRise = verticalTolerance,
    maxDrop = verticalTolerance
  } = {}) {
    const left = getSurfaceAt(a, { maxRise, maxDrop });
    const right = getSurfaceAt(b, { maxRise, maxDrop });
    if (!left || !right) return false;
    if (left.id !== null && right.id !== null) return left.id === right.id ||
      (left.levelId !== null && right.levelId !== null && left.levelId === right.levelId);
    return left.surface === right.surface || Math.abs(left.y - right.y) <= verticalTolerance;
  }

  function canReach(target, {
    horizontalRange = 1.5,
    verticalRange = 1.1,
    requireSameSurface = true
  } = {}) {
    const origin = actor?.position;
    const point = target?.getWorldPosition
      ? target.getWorldPosition(targetPosition)
      : target?.position ?? target;
    if (!origin || !point || ![point.x, point.y, point.z].every(Number.isFinite)) return false;
    if (Math.hypot(point.x - origin.x, point.z - origin.z) > horizontalRange) return false;
    if (Math.abs(point.y - origin.y) > verticalRange) return false;
    return !requireSameSurface || isSameSurface(origin, point, { verticalTolerance: 0.12, maxRise: verticalRange, maxDrop: verticalRange });
  }

  function canReachSeat(seat, {
    horizontalRange = 0.9,
    maxSeatRise = 1.1,
    minSeatRise = 0.15,
    seatHeight = 0.45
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

    const seatFloorY = Number.isFinite(seat.floorY)
      ? seat.floorY
      : Number.isFinite(seat.surfaceY)
        ? seat.surfaceY
        : seatY - (seat.cushionHeight ?? seatHeight);
    const targetFloorPoint = { x, y: seatFloorY + 0.02, z };
    const current = getSurfaceAt(origin, { maxRise: 0.12, maxDrop: 0.35 });
    const target = getSurfaceAt(targetFloorPoint, { maxRise: 0.12, maxDrop: 0.12 });
    // 床面メタデータがある場合は面の同一性を優先。旧形式の部屋では高さ差で互換判定する。
    if (current && seat.surfaceId !== undefined && seat.surfaceId !== null) return current.id === seat.surfaceId;
    if (current && target) {
      if (current.id !== null && target.id !== null) return current.id === target.id ||
        (current.levelId !== null && target.levelId !== null && current.levelId === target.levelId);
      return current.surface === target.surface || Math.abs(current.y - target.y) <= 0.12;
    }
    return Math.abs((current?.y ?? origin.y) - seatFloorY) <= 0.12;
  }

  return {
    getSurfaceAt,
    getCurrentSurface,
    getSupportHeight,
    isSameSurface,
    canReach,
    canReachSeat
  };
}
