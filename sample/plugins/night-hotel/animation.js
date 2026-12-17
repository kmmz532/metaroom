import * as THREE from 'three';
import { unlockGrip, lockFrame } from './items.js';
import { unlockInsertion } from './interaction-motion.js';
import { scaredMouth } from '../../scared-mouth.js';
import { scaredBrows } from '../../scared-brows.js';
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
      const weights = {};
      if (available.has('eyeWide')) weights.eyeWide = 0.65 + 0.35 * intensity;
      Object.assign(weights,scaredBrows({lift:.85+.15*intensity,has:id=>available.has(id)}));
      Object.assign(weights, scaredMouth({ open: 0.42 + 0.48 * intensity, tremble: 0, has: (id) => available.has(id) }));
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
      activeFear = null;faceParts=null;
    }
  }
  function updateFear(dt){
    if(!scared||activeFear!==CUSTOM_EXPRESSION||getActiveExpression()!==CUSTOM_EXPRESSION||!faceParts)return;
    fearTime+=dt;faceClock+=dt;if(faceClock<.04)return;faceClock=0;
    // Brief startle, then sustained fear rather than an unchanging open mouth.
    const shock=Math.exp(-fearTime*2.5)*(fearPhase==='waiting'?.45:1);
    const tense=.42+.43*strength;
    const weights={};
    const add=(id,value)=>{if(faceParts.has(id))weights[id]=Math.min(1,Math.max(0,value));};
    add('eyeWide',tense+.20*shock);
    Object.assign(weights,scaredBrows({lift:.8+.2*strength,has:id=>faceParts.has(id)}));
    const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
    Object.assign(weights,scaredMouth({open:.25+.25*strength+.45*shock,time:fearTime,tremble:still?0:strength,has:id=>faceParts.has(id)}));
    setCustomExpression(weights);
  }
  return { play, fear, updateFear };
}
