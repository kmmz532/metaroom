import * as THREE from 'three';

const TAU = Math.PI * 2;

export const CASINO_UPPER_FLOOR_Y = 3.9;
export const CASINO_STAIR_STEPS = 33;
export const CASINO_STAIR_TREAD = 0.30;
export const CASINO_STAIR_WIDTH = 1.8;
export const CASINO_STAIR_START_Z = -9.55;
export const CASINO_STAIR_OVERLAP = 0.08;
export const CASINO_STAIR_RISE = CASINO_UPPER_FLOOR_Y / CASINO_STAIR_STEPS;

// Move a mezzanine furniture collider into world height. Colliders without an
// explicit lower bound start at the upper floor, never extend down to level one.
export function liftCasinoCollider(collider, floorY = CASINO_UPPER_FLOOR_Y) {
  const lifted = { ...collider, minY: (collider.minY ?? 0) + floorY };
  if (collider.topY !== undefined) lifted.topY = collider.topY + floorY;
  if (collider.height !== undefined) lifted.height = collider.height + floorY;
  return lifted;
}

// Bring a selected symbol to the front while preserving several full turns.
export function slotStopRotation(symbolIndex, currentRotation = 0, extraTurns = 3, symbolCount = 7) {
  if (!Number.isInteger(symbolIndex) || symbolIndex < 0 || symbolIndex >= symbolCount || symbolCount < 2) {
    throw new RangeError('Invalid slot symbol index');
  }
  const step = TAU / symbolCount;
  const remainder = THREE.MathUtils.euclideanModulo(symbolIndex * step - currentRotation, TAU);
  return currentRotation + Math.max(1, Math.floor(extraTurns)) * TAU + remainder;
}

// World-space supports for the walkable upper VIP floor and its shallow stair.
export function createCasinoVerticalSupports({ x = 0, z = 0 } = {}) {
  const floor = {
    id: 'casino-upper-floor',
    minX: x - 28.65, maxX: x - 7.35,
    minZ: z - 26.45, maxZ: z - 19.15,
    minY: CASINO_UPPER_FLOOR_Y - 0.18,
    topY: CASINO_UPPER_FLOOR_Y,
    height: CASINO_UPPER_FLOOR_Y
  };
  const stairs = Array.from({ length: CASINO_STAIR_STEPS }, (_, i) => {
    const centreZ = CASINO_STAIR_START_Z - (i + 0.5) * CASINO_STAIR_TREAD;
    const topY = (i + 1) * CASINO_STAIR_RISE;
    return {
      id: 'casino-stair-' + i,
      minX: x - 26.2 - CASINO_STAIR_WIDTH / 2, maxX: x - 26.2 + CASINO_STAIR_WIDTH / 2,
      // The support volumes overlap slightly in Z so movement cannot fall
      // through a seam, while the step rise remains within the movement step height.
      minZ: z + centreZ - CASINO_STAIR_TREAD / 2 - CASINO_STAIR_OVERLAP,
      maxZ: z + centreZ + CASINO_STAIR_TREAD / 2 + CASINO_STAIR_OVERLAP,
      minY: i * CASINO_STAIR_RISE, topY, height: topY
    };
  });
  return [floor, ...stairs];
}

// Atomically reserve a slot cabinet for one spin so repeated interaction
// events cannot charge a second wager or overwrite the active reel targets.
export function tryStartCasinoSlotSpin(slot, duration = 2.25) {
  if (!slot || slot.spinning > 0) return false;
  slot.spinning = duration;
  slot.spinElapsed = 0;
  return true;
}

// World-space obstacle boxes. Height makes furniture solid without making it walkable.
export function createCasinoCollisionBoxes({ x = 0, z = 0 } = {}) {
  const rect = (id, dx, dz, width, depth, height) => ({
    id, minX: x + dx - width / 2, maxX: x + dx + width / 2,
    minZ: z + dz - depth / 2, maxZ: z + dz + depth / 2, height
  });
  const boxes = [
    rect('casino-west-wall', -29, -18, 0.3, 18, 3.8),
    rect('casino-north-wall', -18, -27, 22, 0.3, 3.8),
    rect('casino-south-wall', -18, -9, 22, 0.3, 3.8),
    rect('casino-east-wall-north', -7, -23.75, 0.3, 6.5, 3.8),
    rect('casino-east-wall-south', -7, -12.25, 0.3, 6.5, 3.8),
    rect('casino-portico-post-north', -6.45, -20.55, 0.24, 0.24, 3.72),
    rect('casino-portico-post-south', -6.45, -15.45, 0.24, 0.24, 3.72),
    rect('casino-roulette-table', -18, -17.5, 5.0, 3.25, 1.33),
    rect('casino-blackjack-table', -11, -17.5, 4.7, 3.0, 1.18),
    rect('casino-dealer', -8.05, -19.35, 0.62, 0.54, 2.4),
    rect('casino-cashier-counter', -8.2, -21.4, 2.18, 1.28, 1.35),
    rect('casino-chip-stack-1', -21.1, -15.4, 0.42, 0.42, 0.85),
    rect('casino-chip-stack-2', -14.7, -15.4, 0.42, 0.42, 0.78),
    rect('casino-chip-stack-3', -13.1, -19.5, 0.42, 0.42, 0.92)
  ];
  for (let i = 0; i < 4; i++) {
    boxes.push(rect('casino-slot-' + i, -25 + i * 4.5, -24.55, 1.9, 1.66, 2.3));
  }
  return boxes;
}
