import * as THREE from 'three';
import { getActiveExpression, setExpression, getCustomExpression, setCustomExpression, adjustableExpressions, availableExpressions, CUSTOM_EXPRESSION } from '@metaroom/avatar/avatar-expression-state.js';

export const ease = (value) => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

export function createHotelAnimation(context) {
  const { player } = context;
  let previous = null;
  let previousWeights = null;
  let activeFear = null;
  let scared = false;
  const validPosition = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
  function reach(params = {}, handle = null) {
    if (!validPosition(params.position)) return null;
    const point = new THREE.Vector3(...params.position);
    const target = new THREE.Vector3();
    const low = THREE.MathUtils.clamp((1 - point.y) * 0.9, 0, 0.65);
    return {
      duration: 1.1,
      blendTime: 0.14,
      showHands: true,
      face: { x: point.x, z: point.z },
      aim(time) {
        if (handle) handle.getWorldPosition(target);
        else target.copy(point);
        return { rightTarget: target, rightPalm: [0, 0, 1], weight: 1 - ease((time - 0.85) / 0.25) };
      },
      body: () => ({ lean: 12 + low * 18, crouch: low }),
      grip: (time) => ease((time - 0.12) / 0.15) * (1 - ease((time - 0.78) / 0.2))
    };
  }
  context.register('avatar-action', 'hotel-reach', (params) => reach(params));
  function play(handle) {
    if (!handle) return;
    const params = { position: handle.getWorldPosition(new THREE.Vector3()).toArray() };
    player.playEmote('hotel-reach', reach(params, handle), params);
  }
  function fear(on) {
    if (on === scared) return;
    scared = on;
    if (on) {
      previous = getActiveExpression();
      previousWeights = getCustomExpression();
      const available = new Set(adjustableExpressions().map(({ id }) => id));
      const weights = {};
      if (available.has('eyeWide')) weights.eyeWide = 1;
      if (available.has('browUp')) weights.browUp = 0.85;
      if (available.has('mouthO')) weights.mouthO = 0.7;
      else if (available.has('mouthOpen')) weights.mouthOpen = 0.75;
      const surprised = availableExpressions().some(({ id }) => id === 'surprised');
      // Use the whole expression when it is the only way to open the eyes.
      if (!available.has('eyeWide') && surprised) activeFear = 'surprised';
      else if (Object.keys(weights).length) {
        activeFear = CUSTOM_EXPRESSION;
        setCustomExpression(weights);
      } else activeFear = surprised ? 'surprised' : null;
      if (activeFear && getActiveExpression() !== activeFear) setExpression(activeFear);
    } else {
      if (activeFear === CUSTOM_EXPRESSION && previousWeights) setCustomExpression(previousWeights);
      if (activeFear && getActiveExpression() === activeFear && previous !== activeFear) setExpression(previous);
      activeFear = null;
    }
  }
  return { play, fear };
}
