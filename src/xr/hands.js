// コントローラーの位置と向きを、レーザー・アバターの腕・持ち物に使う形へ直す
import * as THREE from 'three';
import { setTrackedHands, trackedHandAt } from '../avatar/pose.js';

const WRIST = 0.07; // 握っている所から手首まで（m）

export function createVrHands({ vr, rig, player = null }) {
  const matrix = new THREE.Matrix4();
  const actor = new THREE.Matrix4();
  const point = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const pointing = new THREE.Vector3();
  const laser = { origin: new THREE.Vector3(), direction: new THREE.Vector3() };
  const world = { origin: new THREE.Vector3(), direction: pointing };
  let aimed = false;
  let pose = null;
  function clear() {
    aimed = false;
    pose = null;
    if (!player) return;
    setTrackedHands(player.trackedHands, null);
    player.handDirection = null;
  }
  return {
    update() {
      const ray = vr.pose('right') ?? vr.pose('left');
      aimed = Boolean(ray);
      if (ray) {
        matrix.fromArray(ray);
        laser.origin.setFromMatrixPosition(matrix);
        laser.direction.set(0, 0, -1).transformDirection(matrix);
        pointing.copy(laser.direction).transformDirection(rig.matrixWorld);
        world.origin.copy(laser.origin).applyMatrix4(rig.matrixWorld);
      }
      if (!player) return;
      player.handDirection = vr.pose('right') ? pointing : null;
      player.group.updateWorldMatrix(true, false);
      actor.copy(player.group.matrixWorld).invert().multiply(rig.matrixWorld);
      const places = {};
      pose = {};
      for (const side of ['left', 'right']) {
        const grip = vr.pose(side, 'gripSpace');
        const target = vr.pose(side);
        if (!grip || !target) continue;
        axis.set(0, 0, -1).transformDirection(matrix.fromArray(target).premultiply(actor));
        const direction = axis.toArray();
        matrix.fromArray(grip).premultiply(actor);
        point.setFromMatrixPosition(matrix).addScaledVector(axis, -WRIST);
        places[side] = trackedHandAt(point, Math.max(player.avatar.height ?? 1.6, 0.1));
        // 手の甲は、右手が +X、左手が -X を向く（WebXR の gripSpace）
        axis.set(side === 'right' ? -1 : 1, 0, 0).transformDirection(matrix);
        pose[side] = { direction, palm: axis.toArray() };
      }
      setTrackedHands(player.trackedHands, places);
    },
    clear,
    pose: () => pose,
    // 指している光線。ray は rig 基準、worldRay は世界座標
    ray: () => (aimed ? laser : null),
    worldRay: () => (aimed ? world : null),
    direction: () => (vr.isPresenting() && aimed ? pointing : null)
  };
}
