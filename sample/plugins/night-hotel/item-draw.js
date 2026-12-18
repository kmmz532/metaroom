const ITEM_VISIBLE_DRAW = 0.25;
const ITEM_READY_DRAW = 0.94;

function advanceItemDraw(value, wanted, dt) {
  return Math.max(0, Math.min(1, value + Math.max(0, dt) * (wanted ? 1.65 : -2)));
}

// The item in a member's right hand, shared by the local player and the companion.
// They differ only in who selects the item and which way the beam points.
// Codes: F flashlight, L lighter, P lockpick, K key. allowed: the hand is free to hold an item.
export function createEquipment() {
  let held = '';
  let draw = 0;
  let allowed = false;
  const ready = () => allowed && draw >= ITEM_READY_DRAW;
  const shown = () => (allowed && draw > ITEM_VISIBLE_DRAW ? held : '');
  return {
    get held() { return held; },
    get draw() { return allowed ? draw : 0; },
    ready,
    shown,
    reset() { held = ''; draw = 0; allowed = false; },
    // Returns true in the frame the item becomes usable.
    update(selected, canHold, dt) {
      allowed = canHold;
      if (draw <= 0) held = selected;
      const wanted = Boolean(held) && held === selected && allowed;
      const before = draw;
      draw = advanceItemDraw(draw, wanted, dt);
      return wanted && before < ITEM_READY_DRAW && draw >= ITEM_READY_DRAW;
    },
    beam: (on) => on && held === 'F' && ready(),
    // Fields every member's screen draws. prop: a tool in use, shown regardless of the draw.
    action: (on, prop = '') => ({
      hotelHeld: prop || shown(),
      hotelLight: shown() === 'F',
      hotelLightDraw: allowed ? Math.round(draw * 100) / 100 : 0,
      hotelBeam: on && held === 'F' && ready()
    })
  };
}

export const beamAim = (yaw, pitch) => ({ hotelBeamYaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)), hotelBeamPitch: pitch });

// Equipment contributes to the shared arm pose without overriding another plugin's grip.
export const mergeEquipmentPose = (pose, draw) => ({ ...pose, heldRight: Math.max(pose.heldRight ?? 0, draw) });
