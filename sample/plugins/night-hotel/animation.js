import * as THREE from 'three';
import { unlockGrip, lockFrame } from '../../rooms/night-hotel/items.js';
import { unlockInsertion } from './interaction-motion.js';
import { EXHAUSTION_ACTION, ease, exhaustionAction } from './api/index.js';

// Parameters that aim a hand at a handle, a pickup or a keyhole.
export function reachParams(handle, mode='reach', prop='') {
  const point=mode==='unlock'&&prop?unlockGrip(handle,prop,.018):handle.getWorldPosition(new THREE.Vector3());
  return { position: point.toArray(), mode, prop, ...(mode==='unlock'&&prop?{normal:lockFrame(handle).normal.toArray()}: {}) };
}

const validPosition = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
// The avatar stretches a hand out to a point, or to a moving handle.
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
// Plays the motion for the local player. The stages share the action's name, so others see it too.
export function playReach(player, handle, mode='reach', prop='') {
  if (!handle) return;
  const params = reachParams(handle, mode, prop);
  player.playEmote('hotel-reach', reach(params, handle), params);
}

export function createHotelAnimation(context) {
  const { player } = context;
  context.register('avatar-action', 'hotel-reach', (params) => reach(params));
  context.register('avatar-action', EXHAUSTION_ACTION, exhaustionAction);
  return { play: (handle, mode, prop) => playReach(player, handle, mode, prop) };
}
