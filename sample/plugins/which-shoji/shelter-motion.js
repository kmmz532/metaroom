// Slide the fusuma fully out of the aperture before the visitor crosses it.
// Match the hotel's approach/open, enter/exit and closing cadence.
const ease = value => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};
export const CLOSET_SECONDS = 1.25;
export function closetMotionFrame(elapsed, entering, reduced = false) {
  if (reduced || elapsed >= CLOSET_SECONDS) return { open: 0, travel: entering ? 1 : 0, walking: false, done: true };
  const open = elapsed < .3 ? ease(elapsed / .3) : elapsed <= .95 ? 1 : 1 - ease((elapsed - .95) / .3);
  const progress = ease((elapsed - .3) / .65);
  return { open, travel: entering ? progress : 1 - progress, walking: elapsed > .3 && elapsed < .95, done: false };
}

// Kneel beside the bedding or table, lift the fabric, move beneath it,
// then settle. Exit evaluates the same motion in reverse.
export const FABRIC_SECONDS = 1.85;
export function fabricMotionFrame(kind, elapsed, entering, reduced = false) {
  const done = reduced || elapsed >= FABRIC_SECONDS;
  const progress = done ? 1 : Math.max(0, elapsed / FABRIC_SECONDS);
  const p = entering ? progress : 1 - progress;
  const lower = ease(p / .28), travel = ease((p - .28) / .46);
  const open = ease((p - .12) / .20) * (1 - ease((p - .70) / .25));
  const settle = ease((p - .70) / .28);
  return {
    travel, bend: lower * (1 - ease((p - .53) / .35)),
    prone: kind === 'table' ? ease((p - .18) / .34) : 0,
    recline: kind === 'futon' ? ease((p - .35) / .48) : 0,
    open: reduced ? 0 : open, settled: settle, done
  };
}

export function fabricPose(frame) {
  return frame ? { crouch: frame.bend, deep: frame.bend, prone: frame.prone, recline: frame.recline, restHeight: .24 } : {};
}
