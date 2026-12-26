import { SHOJI_ROOM } from '../../rooms/which-shoji/layout.js';

// The physical doorway has its own presentation; menu travel skips it, not
// the session initialisation. Room and destination coordinates must agree.
export function visitShojiReception({ portal, player, enterReception, placeReception }) {
  if (portal.room() === SHOJI_ROOM) return true;
  if (portal.isUsing()) return false;
  player.interaction?.cancelApproach();
  player.sitting?.reset?.();
  player.movement?.resetPosture?.();
  portal.setRoom(SHOJI_ROOM);
  enterReception();
  placeReception();
  return true;
}
