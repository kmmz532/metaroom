import { reducedMotion } from 'metaroom/reduced-motion.js';
import * as THREE from 'three';
import { unlockGrip, lockFrame } from '../../rooms/night-hotel/items.js';
import { unlockInsertion } from './interaction-motion.js';
import { fearWeights } from '../surprised/scared-face.js';
import { getActiveExpression, setExpression, getCustomExpression, setCustomExpression, adjustableExpressions, availableExpressions, CUSTOM_EXPRESSION } from '@metaroom/avatar/avatar-expression-state.js';

export const ease = (value) => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

// Parameters that aim a hand at a handle, a pickup or a keyhole.
export function reachParams(handle, mode='reach', prop='') {
  const point=mode==='unlock'&&prop?unlockGrip(handle,prop,.018):handle.getWorldPosition(new THREE.Vector3());
  return { position: point.toArray(), mode, prop, ...(mode==='unlock'&&prop?{normal:lockFrame(handle).normal.toArray()}: {}) };
}

export function createHotelAnimation(context) {
  const { player } = context;
  let previous = null;
  let previousWeights = null;
  let activeFear = null;
  let scared = false;
  let strength = 0;
  let fearPhase='', fearTime=0, faceClock=0, faceParts=null;
  const validPosition = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
  function reach(params = {}, handle = null) {
    if (!validPosition(params.position)) return null;
    const point = new THREE.Vector3(...params.position);
    const target = new THREE.Vector3();
    const normal=Array.isArray(params.normal)?new THREE.Vector3(...params.normal):null;
    const low = THREE.MathUtils.clamp((1 - point.y) * 0.9, 0, 0.65);
    const release=params.mode==='unlock'?.87:params.mode==='pickup'?.67:.85;
    return {
      duration: 1.1,
      blendTime: 0.14,
      showHands: true,
      face: { x: point.x, z: point.z },
      aim(time) {
        if (handle && params.mode==='unlock' && params.prop)target.copy(unlockGrip(handle,params.prop,unlockInsertion(time)));
        else if (handle) handle.getWorldPosition(target);
        else {target.copy(point);if(params.mode==='unlock'&&normal)target.addScaledVector(normal,.018-unlockInsertion(time));}
        return { rightTarget: target, rightPalm: [0, 0, 1], weight: 1 - ease((time - release) / (1.1-release)) };
      },
      body: () => ({ lean: 12 + low * 18, crouch: low }),
      grip: (time) => ease((time - 0.12) / 0.15) * (1 - ease((time - release) / (1.1-release)))
    };
  }
  context.register('avatar-action', 'hotel-reach', (params) => reach(params));
  function play(handle, mode='reach', prop='') {
    if (!handle) return;
    const params = reachParams(handle, mode, prop);
    player.playEmote('hotel-reach', reach(params, handle), params);
  }
  function fear(on, intensity = 1, phase='') {
    if (on === scared && (!on || strength === intensity && phase===fearPhase)) return;
    fearPhase=phase;fearTime=0;faceClock=0;
    const beginning = on && !scared;
    scared = on;
    strength = intensity;
    if (on) {
      if (beginning) {
        previous = getActiveExpression();
        previousWeights = getCustomExpression();
      }
      const available = new Set(adjustableExpressions().map(({ id }) => id));
      faceParts=available;
      const weights = fearWeights(available,intensity,0,{initial:true});
      const surprised = availableExpressions().some(({ id }) => id === 'surprised');
      // Prefer the model-authored expression over individual morphs.
      if (surprised) activeFear = 'surprised';
      else if (Object.keys(weights).length) {
        activeFear = CUSTOM_EXPRESSION;
        setCustomExpression(weights);
      } else activeFear = surprised ? 'surprised' : null;
      if (activeFear && getActiveExpression() !== activeFear) setExpression(activeFear);
    } else {
      if (activeFear === CUSTOM_EXPRESSION && previousWeights) setCustomExpression(previousWeights);
      if (activeFear && getActiveExpression() === activeFear && previous !== activeFear) setExpression(previous);
      activeFear = null;faceParts=null;
    }
  }
  function updateFear(dt){
    if(!scared||activeFear!==CUSTOM_EXPRESSION||getActiveExpression()!==CUSTOM_EXPRESSION||!faceParts)return;
    fearTime+=dt;faceClock+=dt;if(faceClock<.04)return;faceClock=0;
    // Brief startle, then sustained fear rather than an unchanging open mouth.
    const weights=fearWeights(faceParts,strength,fearTime,{waiting:fearPhase==='waiting',reduced:reducedMotion.matches});
    setCustomExpression(weights);
  }
  function exhaustion() {
    const action = {
      duration: 3,
      blendTime: .22,
      body(time) {
        const weight = ease(time/.25)*(1-ease((time-2.55)/.45));
        const breath = Math.sin(time*Math.PI*3.4);
        return { lean: weight*(24+3*breath), crouch: weight*(.14+.025*breath) };
      }
    };
    player.playEmote('hotel-exhaustion', action, {});
  }
  context.register('avatar-action', 'hotel-exhaustion', () => ({
    duration: 3, blendTime: .22,
    body(time) {
      const weight = ease(time/.25)*(1-ease((time-2.55)/.45));
      const breath = Math.sin(time*Math.PI*3.4);
      return { lean: weight*(24+3*breath), crouch: weight*(.14+.025*breath) };
    }
  }));
  return { play, fear, updateFear, exhaustion };
}
