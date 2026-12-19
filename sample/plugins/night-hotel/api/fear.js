// How a frightened visitor looks: trembling, an anxious gaze and the face.
// Phases are shared by the stages: waiting, warning, passing, rebound, chase-intro, chase and failed.
import { reducedMotion } from 'metaroom/reduced-motion.js';
import { createFearFace } from '../../surprised/scared-face.js';
import { getActiveExpression, setExpression, getCustomExpression, setCustomExpression, adjustableExpressions, availableExpressions, CUSTOM_EXPRESSION } from '@metaroom/avatar/avatar-expression-state.js';

const LEVELS = { waiting: 0.35, warning: 0.75, rebound: 0.75, passing: 1, 'chase-intro': 1, chase: 1, failed: 1 };
export const fearLevel = (phase) => LEVELS[phase] ?? 0;
export const anxiousGaze = (level) => (level > 0 ? Math.min(1, 0.45 + level * 0.75) : 0);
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
    update(dt) {
      if (!scared || active !== CUSTOM_EXPRESSION || getActiveExpression() !== CUSTOM_EXPRESSION || !parts) return;
      clock += dt;
      if (clock < 0.04) return;
      setCustomExpression(face.update(parts, strength, clock, { reduced: reducedMotion.matches }).face);
      clock = 0;
    }
  };
}
