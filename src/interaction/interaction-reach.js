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
    const instance = action.worldObject ?? WorldObject.of(action.target);
    if (instance && !instance.active) return false;
    if (action.occlusion === false) return true;
    const target = this.point(action.target, action, this.#point);
    const actor = this.#position();
    if (!target || !finitePoint(actor)) return false;
    this.#origin.copy(actor);
    this.#origin.y += this.#reachHeight();
    if (!finitePoint(this.#origin)) return false;
    // Implicit point anchors may be inside their furniture. Explicit bounds
    // describe a reachable surface and require an unobstructed segment.
    return !this.#query.findOccluder(this.#origin, target, {
      allowTargetInterior: action.interactionBounds == null
        ? collider => WorldObject.of(collider) === instance
        : false
    });
  }
}
