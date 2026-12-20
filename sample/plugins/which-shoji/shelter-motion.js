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
