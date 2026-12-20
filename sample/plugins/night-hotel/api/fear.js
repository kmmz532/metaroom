// How a frightened visitor looks: trembling, an anxious gaze and the face.
// Phases are shared by the stages: waiting, warning, passing, rebound, chase-intro, chase and failed.
import { reducedMotion } from 'metaroom/reduced-motion.js';
import { createFearFace } from '../../surprised/scared-face.js';
import { getActiveExpression, setExpression, getCustomExpression, setCustomExpression, adjustableExpressions, availableExpressions, CUSTOM_EXPRESSION } from '@metaroom/avatar/avatar-expression-state.js';

import { anxiousGaze } from './fear-state.js';
export { fearLevel, anxiousGaze, fearAction } from './fear-state.js';
// For the filter player:pose-context.
export const fearPose = (level, reduced = reducedMotion.matches) => ({
  tremor: reduced ? 0 : level,
  anxiousGaze: anxiousGaze(level) * (reduced ? 0.35 : 1)
});

// The local avatar's face. set(on, intensity, phase) when the situation changes, update(dt) every frame.
// The expression that the visitor had chosen returns afterwards.
export function createFearExpression() {
  let previous = null, previousWeights = null, active = null;
  let scared = false, strength = 0, shownPhase = '', clock = 0, parts = null, face = null;
  let breathing = false, breathClock = 0, breathPrevious = null, breathWeights = null, lastBreathMouth = null, breathMouthId = null, breathHasFrown = false;
  return {
    set(on, intensity = 1, phase = '') {
      if (on === scared && (!on || (strength === intensity && phase === shownPhase))) return;
      const beginning = on && !scared;
      shownPhase = phase;
      clock = 0;
      scared = on;
      strength = intensity;
      if (on) {
        if (beginning) {
          previous = getActiveExpression();
          previousWeights = getCustomExpression();
        }
        parts = new Set(adjustableExpressions().map(({ id }) => id));
        if (availableExpressions().some(({ id }) => id === 'surprised')) parts.add('surprised');
        face = createFearFace();
        const first = face.update(parts, intensity, 0, { initial: true });
        active = first.expression ?? (first.face ? CUSTOM_EXPRESSION : null);
        if (active === CUSTOM_EXPRESSION) setCustomExpression(first.face);
        if (active && getActiveExpression() !== active) setExpression(active);
      } else {
        if (active === CUSTOM_EXPRESSION && previousWeights) setCustomExpression(previousWeights);
        if (active && getActiveExpression() === active && previous !== active) setExpression(previous);
        active = parts = face = null;
      }
    },
    setBreathing(on) {
      if (on === breathing) return;
      breathing = on;
      breathClock = 0;
      if (on) {
        const available = new Set(adjustableExpressions().map(({ id }) => id));
        breathMouthId = available.has('mouthOpen') ? 'mouthOpen' : available.has('mouthO') ? 'mouthO' : null;
        if (!breathMouthId) { breathing = false; return; }
        breathHasFrown = breathMouthId === 'mouthO' && available.has('mouthFrown');
        breathPrevious = getActiveExpression();
        breathWeights = getCustomExpression();
        lastBreathMouth = 0.12;
        setCustomExpression({ ...breathWeights, [breathMouthId]: lastBreathMouth, ...(breathHasFrown ? { mouthFrown: 1 - lastBreathMouth } : {}) });
        setExpression(CUSTOM_EXPRESSION);
      } else {
        const current = getCustomExpression();
        if (getActiveExpression() === CUSTOM_EXPRESSION && current[breathMouthId] === lastBreathMouth) {
          setCustomExpression(breathWeights ?? {});
          if (breathPrevious && breathPrevious !== CUSTOM_EXPRESSION) setExpression(breathPrevious);
        }
        breathPrevious = breathWeights = lastBreathMouth = breathMouthId = null;
        breathHasFrown = false;
      }
    },
    update(dt) {
      if (scared && active === CUSTOM_EXPRESSION && getActiveExpression() === CUSTOM_EXPRESSION && parts) {
        clock += dt;
        if (clock >= 0.04) {
          setCustomExpression(face.update(parts, strength, clock, { reduced: reducedMotion.matches }).face);
          clock = 0;
        }
      }
      if (breathing && getActiveExpression() === CUSTOM_EXPRESSION) {
        breathClock += Math.max(0, Number.isFinite(dt) ? dt : 0);
        const pulse = 0.12 + 0.48 * (0.5 - 0.5 * Math.cos(breathClock * Math.PI * 2 / 1.25));
        lastBreathMouth = pulse;
        setCustomExpression({ ...getCustomExpression(), [breathMouthId]: pulse, ...(breathHasFrown ? { mouthFrown: 1 - pulse } : {}) });
      }
    }
  };
}
