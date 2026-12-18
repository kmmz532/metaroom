// Shared equipment animation state for local and autonomous players.
export const ITEM_VISIBLE_DRAW = 0.25;
export const ITEM_READY_DRAW = 0.94;

export function advanceItemDraw(value, wanted, dt) {
  return Math.max(0, Math.min(1, value + Math.max(0, dt) * (wanted ? 1.65 : -2)));
}
