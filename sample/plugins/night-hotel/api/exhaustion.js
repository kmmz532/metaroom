// The motion of catching one's breath. Night Hotel registers it as the avatar action EXHAUSTION_ACTION,
// so every stage can play it and the other members see it.
import { reducedMotion } from 'metaroom/reduced-motion.js';
import { EXHAUSTION_ACTION, EXHAUSTION_SECONDS } from './stamina.js';

export const ease = (value) => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

export function exhaustionAction() {
  return {
    duration: EXHAUSTION_SECONDS, blendTime: 0.22,
    body(time) {
      const weight = ease(time / 0.25) * (1 - ease((time - 2.55) / 0.45));
      // Deepest lean on each exhale of exhausted-breath.mp3 (0.15, 0.95, 1.8 and 2.55 s).
      const breath = reducedMotion.matches ? 0 : Math.cos((time - 0.15) * Math.PI * 2 / 0.81);
      return { lean: weight * (24 + 3 * breath), crouch: weight * (0.14 + 0.025 * breath) };
    }
  };
}
export const playExhaustion = (player) => player.playEmote(EXHAUSTION_ACTION, exhaustionAction(), {});
