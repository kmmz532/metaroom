import { SHOJI_AREA } from '../../rooms/which-shoji/layout.js';

// The physical doorway has its own presentation; menu travel skips it, not
// the session initialisation. Area and destination coordinates must agree.
export function visitShojiReception({ portal, player, enterReception, placeReception }) {
  if (portal.area() === SHOJI_AREA) return true;
  if (portal.isUsing() || player.group.position.y !== 0 || player.movement.jump.active ||
      player.sitState.active || player.movement.isProne()) return false;
  player.interaction?.cancelApproach();
  portal.setArea(SHOJI_AREA);
  enterReception();
  placeReception();
  return true;
}
