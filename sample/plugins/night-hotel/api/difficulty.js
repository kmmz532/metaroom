// Shared horror-game timing and wrong-door outcome. Each stage owns its state and presentation.
export const HORROR_DIFFICULTIES = Object.freeze(['classic', 'hard']);
export const horrorTiming = Object.freeze({
  classic: Object.freeze({ warning: 7, repeatWarning: 3.5, hintDelay: 60 }),
  hard: Object.freeze({ warning: 5, repeatWarning: 2.5, hintDelay: 90 })
});
export function wrongDoorPenalty(roll) {
  return roll < .1 ? 'eliminated' : roll < .7 ? 'fright' : 'blackout';
}
