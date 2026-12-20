import * as THREE from 'three';
import { potMotionFrame, potClamp as clamp, potEase as ease, POT_CONTACT, POT_RELEASE, POT_READY } from '../../rooms/which-shoji/pot-motion.js';

const point = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
export function potThrowAction(params) {
  if (!point(params?.start) || !point(params?.impact) || Math.hypot(params.start[0] - params.impact[0], params.start[2] - params.impact[2]) > 1.6) return null;
  const { start, impact } = params;
  return {
    duration: POT_READY, blendTime: .16, showHands: true,
    face: { x: start[0], z: start[2] },
    aim(time) {
      const frame = potMotionFrame(start, impact, Math.min(time, POT_RELEASE));
      const dx = impact[0] - start[0], dz = impact[2] - start[2], length = Math.hypot(dx, dz) || 1;
      const follow = ease((time - POT_RELEASE) / .3);
      const weight = ease(time / POT_CONTACT) * (1 - ease((time - POT_RELEASE - .23) / .4));
      return { rightTarget: new THREE.Vector3(frame.position[0] + dz / length * .11 + dx * .35 * follow,
        frame.position[1] - .02 - .5 * follow, frame.position[2] - dx / length * .11 + dz * .35 * follow), rightPalm: [0, 0, 1], weight };
    },
    body: time => ({ lean: (19 + Math.max(0, 1 - start[1]) * 19) * (1 - ease((time - .36) / .4)) + 15 * ease((time - POT_RELEASE) / .22) * (1 - ease((time - 1.38) / .35)),
      crouch: .48 * clamp(1 - start[1]) * (1 - ease((time - .38) / .4)) }),
    grip: time => ease((time - .16) / .16) * (1 - ease((time - POT_RELEASE) / .09))
  };
}
