import * as THREE from 'three';
import { closestInteractionPoint } from './geometry.js';
import { ColliderQuery } from '../physics/collider-query.js';
import { WorldObject } from '../world/world-object.js';

export const finitePoint = (point) =>
  Number.isFinite(point?.x) && Number.isFinite(point?.y) && Number.isFinite(point?.z);

// Resolve existing world-space anchors, including seats and moving objects.
export function positionOf(target, out) {
  if (typeof target === 'function') target = target();
  if (!target) return null;
  if (typeof target.getWorldPosition === 'function') {
    const point = target.getWorldPosition(out) ?? out;
    return finitePoint(point) ? point : null;
  }
  const p = target.position ?? target;
  if (!p || typeof p !== 'object') return null;
  const z = p.wz ?? p.z;
  if (!Number.isFinite(p.x) || !Number.isFinite(z)) return null;
  const y = Number.isFinite(p.y) ? p.y : Number.isFinite(p.seatY) ? p.seatY : 0;
  return out.set(p.x, y, z);
}

// Keep horizontal reach for ordinary objects, with a separate floor guard.
export function interactionDistance(player, target, maxVerticalDistance = 1.75) {
  if (!finitePoint(player) || !finitePoint(target) || Math.abs(target.y - player.y) > maxVerticalDistance)
    return Infinity;
  return Math.hypot(target.x - player.x, target.z - player.z);
}

// 操作できる側の水平な向き。front は角度（ラジアン）、{ x, z }、true（対象の +Z）、またはそれらを返す関数
export function frontOf(action) {
  const front = typeof action.front === 'function' ? action.front() : action.front;
  if (front === undefined || front === null || front === false) return null;
  if (Number.isFinite(front)) return { x: Math.sin(front), z: Math.cos(front) };
  if (front === true) {
    const target = typeof action.target === 'function' ? action.target() : action.target;
    if (!target?.matrixWorld) return null;
    target.updateWorldMatrix?.(true, false);
    const { elements } = target.matrixWorld;
    return { x: elements[8], z: elements[10] };
  }
  return Number.isFinite(front.x) && Number.isFinite(front.z) ? { x: front.x, z: front.z } : null;
}

// Actor-specific geometry policy. Owns reusable query buffers, not actions,
// navigation, camera, UI, or collider lifetime.
export class InteractionReach {
  #position;
  #reachHeight;
  #query;
  #point = new THREE.Vector3();
  #origin = new THREE.Vector3();

  constructor({ position, reachHeight = () => 1, colliders = () => [] }) {
    this.#position = position;
    this.#reachHeight = reachHeight;
    this.#query = new ColliderQuery(colliders);
  }

  point(target, action, out) {
    if (action?.interactionBounds == null) return positionOf(target, out);
    const bounds = typeof action.interactionBounds === 'function' ? action.interactionBounds() : action.interactionBounds;
    const anchor = positionOf(target, out);
    return closestInteractionPoint(this.#position(), bounds, out, anchor?.y ?? 0);
  }

  distanceTo(target, action) {
    return interactionDistance(this.#position(), this.point(target, action, this.#point));
  }

  hasClearReach(action) {
    return this.obstacle(action) === null;
  }

  // 操作できない理由 { reason, collider? }。遮る物がなければ null
  //   destroyed: 対象が破棄済み / behind: 操作できない側にいる / occluded: 途中にコライダーがある / invalid: 位置を求められない
  obstacle(action) {
    const instance = action.worldObject ?? WorldObject.of(action.target);
    if (instance && !instance.active) return { reason: 'destroyed' };
    const front = frontOf(action);
    if (front) {
      const anchor = this.point(action.target, action, this.#point);
      const { x, z } = this.#position();
      if (anchor && (x - anchor.x) * front.x + (z - anchor.z) * front.z <= 0) return { reason: 'behind' };
    }
    if (action.occlusion === false) return null;
    const target = this.point(action.target, action, this.#point);
    const actor = this.#position();
    if (!target || !finitePoint(actor)) return { reason: 'invalid' };
    this.#origin.copy(actor);
    this.#origin.y += this.#reachHeight();
    if (!finitePoint(this.#origin)) return { reason: 'invalid' };
    // Implicit point anchors may be inside their furniture. Explicit bounds
    // describe a reachable surface and require an unobstructed segment.
    const collider = this.#query.findOccluder(this.#origin, target, {
      // 操作する物が分かっていれば、その物自身の当たり判定では遮らない（閉じた扉、取っ手の付いた台など）
      ignore: action.worldObject
        ? collider => WorldObject.of(collider) === action.worldObject || action.worldObject.colliders?.includes(collider)
        : null,
      allowTargetInterior: action.interactionBounds == null
        ? collider => WorldObject.of(collider) === instance
        : false
    });
    return collider ? { reason: 'occluded', collider } : null;
  }
}
