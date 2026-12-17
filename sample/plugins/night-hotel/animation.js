import * as THREE from 'three';
import { unlockGrip } from './items.js';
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
  let strength = 0;
  const validPosition = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
  function reach(params = {}, handle = null) {
    if (!validPosition(params.position)) return null;
    const point = new THREE.Vector3(...params.position);
    const target = new THREE.Vector3();
    const low = THREE.MathUtils.clamp((1 - point.y) * 0.9, 0, 0.65);
    const release=params.mode==='unlock'?.87:params.mode==='pickup'?.67:.85;
    return {
      duration: 1.1,
      blendTime: 0.14,
      showHands: true,
      face: { x: point.x, z: point.z },
      aim(time) {
        if (handle && params.mode==='unlock' && params.prop)target.copy(unlockGrip(handle,params.prop,.018*ease((time-.26)/.36)));
        else if (handle) handle.getWorldPosition(target);
        else target.copy(point);
        return { rightTarget: target, rightPalm: [0, 0, 1], weight: 1 - ease((time - release) / (1.1-release)) };
      },
      body: () => ({ lean: 12 + low * 18, crouch: low }),
      grip: (time) => ease((time - 0.12) / 0.15) * (1 - ease((time - release) / (1.1-release)))
    };
  }
  context.register('avatar-action', 'hotel-reach', (params) => reach(params));
  function play(handle, mode='reach', prop='') {
    if (!handle) return;
    const point=mode==='unlock'&&prop?unlockGrip(handle,prop,.018):handle.getWorldPosition(new THREE.Vector3());
    const params = { position: point.toArray(), mode, prop };
    player.playEmote('hotel-reach', reach(params, handle), params);
  }
  function fear(on, intensity = 1) {
    if (on === scared && (!on || strength === intensity)) return;
    const beginning = on && !scared;
    scared = on;
    strength = intensity;
    if (on) {
      if (beginning) {
        previous = getActiveExpression();
        previousWeights = getCustomExpression();
      }
      const available = new Set(adjustableExpressions().map(({ id }) => id));
      const weights = {};
      if (available.has('eyeWide')) weights.eyeWide = 0.65 + 0.35 * intensity;
      if (available.has('browUp')) weights.browUp = 0.64 + 0.36 * intensity;
      if (available.has('browSad')) weights.browSad = 0.10 + 0.13 * intensity;
      if (available.has('mouthO')) weights.mouthO = 0.42 + 0.48 * intensity;
      else if (available.has('mouthOpen')) weights.mouthOpen = 0.45 + 0.5 * intensity;
      const surprised = availableExpressions().some(({ id }) => id === 'surprised');
      // Use the whole expression when it is the only way to open the eyes.
      if (!available.has('eyeWide') && surprised && !available.has('browUp')) activeFear = 'surprised';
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
