// Shared equipment animation state for local and autonomous players.
export const ITEM_VISIBLE_DRAW = 0.25;
export const ITEM_READY_DRAW = 0.94;

export function advanceItemDraw(value, wanted, dt) {
  return Math.max(0, Math.min(1, value + Math.max(0, dt) * (wanted ? 1.65 : -2)));
}

export function advanceEquipment(held, draw, selected, allowed, dt) {
  if (draw <= 0) held = selected;
  const wanted = Boolean(held) && held === selected && allowed;
  const next = advanceItemDraw(draw, wanted, dt);
  return { held, draw: next, wanted, becameReady: wanted && draw < ITEM_READY_DRAW && next >= ITEM_READY_DRAW };
}
