// The local visitor as a stage sees them: placing, walking to a point and hearing a position.
//
//   const stage = createStageActor(player)
//   stage.place(at, yaw): put the visitor down, standing and looking along yaw
//   stage.walkTo(target, dt, speed): one step of an automatic walk; true on arrival
//   stage.approachClear(from, to): whether ordinary movement can follow the straight line
//   stage.hear(at, reach): { gain, pan } of a sound at that position; half as loud at reach (m)
import * as THREE from 'three';
import { stopEmote } from 'metaroom/avatar/pose.js';
import { dampHeading } from 'metaroom/util.js';
import { resolvedApproach } from './interaction-assist.js';

// The loudness and side of a sound for a listener who looks along yaw.
export function hearFrom(listener, yaw, at, reach = 4) {
  const dx = at.x - listener.x, dz = at.z - listener.z;
  const distance = Math.hypot(dx, dz);
  const pan = THREE.MathUtils.clamp((-Math.cos(yaw) * dx + Math.sin(yaw) * dz) / Math.max(1, distance), -0.85, 0.85);
  return { gain: 1 / (1 + Math.pow(distance / reach, 1.6)), pan };
}

export function createStageActor(player) {
  const actor = player.group;
  const probe = new THREE.Vector3();
  const resolve = (p) => {
    player.movement.resolveCollisions(probe.set(p.x, p.y, p.z), p.y);
    p.x = probe.x;
    p.z = probe.z;
  };
  return {
    place(at, yaw = Math.PI) {
      actor.position.set(at.x, 0, at.z);
      player.sitting.reset();
      player.movement.resetPosture();
      stopEmote(player.emote);
      actor.rotation.y = yaw;
      player.view.setYaw(yaw);
      player.view.setPitch(0);
    },
    walkTo(target, dt, speed = 1.65) {
      const dx = target.x - actor.position.x, dz = target.z - actor.position.z;
      const distance = Math.hypot(dx, dz);
      if (distance < 0.015) return true;
      const step = Math.min(distance, dt * speed);
      actor.position.x += (dx * step) / distance;
      actor.position.z += (dz * step) / distance;
      actor.rotation.y = dampHeading(actor.rotation.y, Math.atan2(dx, dz), dt, 12);
      if (player.firstPerson()) player.view.setYaw(actor.rotation.y);
      player.gait.advance(dt, speed);
      return distance - step < 0.015;
    },
    approachClear: (from, to) => resolvedApproach(from, to, resolve),
    hear: (at, reach) => hearFrom(actor.position, player.view.state.yaw, at, reach)
  };
}
