// 自分のアバターが行う動作（腕を振る・拾う・調べる・手を伸ばす）の定義。エモートと同じ形で、マルチプレイでも同期する。
// エモートの一覧（emotes プラグイン）には出さない。
//
//   const actions = createAvatarActions({ camera, actor, rig, height, firstPerson, prone });
//   actions.resolve('pickup', { position, low }) / actions.resolve('swing')
//
// rig() は表示中のアバターのボーン、height() は身長（m）、firstPerson() は1人称かどうか、prone() は伏せている量（0〜1）
import * as THREE from 'three';

const REACH_DURATION = 0.62;
const REACH_BLEND = 0.18;
const SWING_DURATION = 0.58;
// 構え、振り出し、一瞬の伸び、戻りに別々の間隔を割り当てる
const SWING_KEYS = [
  [0, 0],
  [0.075, -0.19],
  [0.19, 1],
  [0.25, 0.93],
  [0.41, 0.12],
  [0.51, -0.09],
  [SWING_DURATION, 0]
];
function swingExtension(t) {
  for (let i = 1; i < SWING_KEYS.length; i++) {
    const [end, to] = SWING_KEYS[i];
    if (t <= end) {
      const [start, from] = SWING_KEYS[i - 1];
      return THREE.MathUtils.lerp(from, to, THREE.MathUtils.smoothstep(t, start, end));
    }
  }
  return 0;
}

export const AVATAR_ACTION_IDS = ['swing', 'inspect', 'pickup', 'reach'];

export function createAvatarActions({ camera, actor, rig, height, firstPerson, prone }) {
  const handViewDirection = new THREE.Vector3();
  // 1人称で手を画面の手前に出す位置
  function foregroundHandTarget(target, side, depth = 0.32) {
    const scale = height() / 1.56;
    const sign = side === 'right' ? 1 : -1;
    const direction = camera.getWorldDirection(handViewDirection);
    const lookingDown = THREE.MathUtils.smoothstep(-direction.y, 0.4, 0.94);
    // 見下ろすほど手を少し前に送る。手首が肩の真下に折れ込むのを防ぐ
    target
      .set(sign * 0.15, depth * THREE.MathUtils.lerp(-0.38, 0.28, lookingDown), -depth * (1 + 0.18 * lookingDown))
      .multiplyScalar(scale);
    return camera.localToWorld(target);
  }

  // ---- 腕を振る ----
  const swingTarget = new THREE.Vector3();
  const swingReach = new THREE.Vector3();
  const swingShoulder = new THREE.Vector3();
  const swingOffset = new THREE.Vector3();
  const swingElbow = new THREE.Vector3();
  const swingBend = new THREE.Vector3();
  const bodyRotation = new THREE.Quaternion();
  const swingRotation = new THREE.Quaternion();
  const swingAngles = new THREE.Euler(0, 0, 0, 'YXZ');
  // 振り始めたときの顔の向き（2人称・3人称では顔の向いている方へ振る）
  const swingFacing = { yaw: 0, pitch: 0 };
  const swing = {
    duration: SWING_DURATION,
    showHands: true,
    blendTime: 0.08,
    aim(t, context = null) {
      const extension = swingExtension(t);
      const palm = [0.44 * (1 - Math.max(0, extension)), -1, 0];
      const bones = context?.rig || rig();
      if (!bones?.rightUpperArm || !bones.rightLowerArm || !bones.rightHand) return {};
      const shoulder = bones.rightUpperArm.bone.getWorldPosition(swingShoulder);
      const elbow = bones.rightLowerArm.bone.getWorldPosition(swingElbow);
      const wrist = bones.rightHand.getWorldPosition(swingOffset);
      const armLength = shoulder.distanceTo(elbow) + elbow.distanceTo(wrist);
      if (!context && firstPerson()) {
        const aim = Math.max(0, extension);
        foregroundHandTarget(swingTarget, 'right', 0.31 + Math.min(0, extension) * 0.22);
        const lookDirection = camera.getWorldDirection(handViewDirection);
        swingOffset.copy(shoulder).sub(camera.position);
        const along = swingOffset.dot(lookDirection);
        const acrossSq = Math.max(0, swingOffset.lengthSq() - along * along);
        const radius = armLength * 0.96;
        // 照準線と腕の可動範囲が交わる位置まで手首を伸ばす
        const depth = Math.max(0.12, along + Math.sqrt(Math.max(0, radius * radius - acrossSq)));
        swingReach.copy(camera.position).addScaledVector(lookDirection, depth);
        const rightTarget = swingTarget.lerp(swingReach, aim);
        swingBend.set(0.65, -1, 0).transformDirection(camera.matrixWorld);
        return { rightTarget, rightBend: swingBend, rightPalm: palm };
      }
      swingOffset.set(
        THREE.MathUtils.lerp(-0.27, 0.17, extension),
        THREE.MathUtils.lerp(-0.35, 0.04, extension),
        THREE.MathUtils.lerp(0.31, 0.91, extension)
      );
      (context?.actor || actor).getWorldQuaternion(bodyRotation);
      const facing = context?.params?.facing || [swingFacing.yaw, swingFacing.pitch];
      swingAngles.set(facing[1], facing[0], 0);
      swingRotation.setFromEuler(swingAngles).premultiply(bodyRotation);
      swingOffset.multiplyScalar(armLength).applyQuaternion(swingRotation);
      swingBend.set(-0.65, -1, 0).applyQuaternion(swingRotation);
      return { rightTarget: shoulder.add(swingOffset), rightBend: swingBend, rightPalm: palm };
    },
    body: (t) => ({ lean: 6 * Math.max(0, swingExtension(t - 0.025)) }),
    grip: () => 1
  };

  // ---- 調べる（上体を少し前に傾ける） ----
  const inspect = {
    duration: 1.6,
    aim: () => ({}),
    body: (t) => ({ lean: 10 * Math.sin(Math.min(1, t / 1.6) * Math.PI) })
  };

  // ---- 拾う。params は { position: [x, y, z], low: 0〜1, target } ----
  function pickup(params = {}) {
    const low = params.low || 0;
    const position = Array.isArray(params.position) ? new THREE.Vector3(...params.position) : null;
    const target = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const mix = (a, b, k) => a.map((v, i) => THREE.MathUtils.lerp(v, b[i], k));
    return {
      duration: 1.5,
      allowProne: true,
      showHands: true,
      face: position ? { x: position.x, z: position.z } : null,
      viewTarget: () => position,
      viewWeight: (t) => 1 - THREE.MathUtils.smoothstep(t, 0.45, 0.78),
      body: () => ({ lean: THREE.MathUtils.lerp(10, 40, low), crouch: 0.55 * low }),
      grip: (t) => THREE.MathUtils.smoothstep(t, 0.4, 0.57),
      aim(t, context = null) {
        const pull = THREE.MathUtils.smoothstep(t, 0.55, 0.95);
        const rightPalm = mix([0, -1, 0.2], [0.6, 0, -0.4], pull);
        const bones = context?.rig || rig();
        const body = context?.actor || actor;
        if (position && !context && firstPerson())
          return { rightTarget: foregroundHandTarget(target, 'right').lerp(position, 1 - pull), rightPalm };
        if (position && (context ? context.prone > 0.01 : prone() > 0.01)) {
          if (!bones?.rightHand) return { rightTarget: position, rightPalm };
          return { rightTarget: bones.rightHand.getWorldPosition(target).lerp(position, 1 - pull), rightPalm };
        }
        let reach = params.target || [0, -0.5, 1];
        if (position && bones?.rightUpperArm && t < 0.45) {
          bones.rightUpperArm.bone.getWorldPosition(target);
          target.subVectors(position, target);
          body.getWorldQuaternion(rotation).invert();
          reach = target.applyQuaternion(rotation).toArray();
        }
        return {
          rightUpper: mix(reach, [-0.25, -0.75, 0.35], pull),
          rightLower: mix(reach, [0.45, 0.55, 0.7], pull),
          rightPalm
        };
      }
    };
  }

  // ---- 手を伸ばして触れる（ボタン・扉など）。params は { position: [x, y, z], hand: 'right' | 'left', low: 0〜1 } ----
  function reach({ position, hand = 'right', low = 0 } = {}) {
    if (!Array.isArray(position)) return null;
    const point = new THREE.Vector3(...position);
    const side = hand === 'left' ? 'left' : 'right';
    return {
      duration: REACH_DURATION,
      blendTime: REACH_BLEND,
      allowProne: true,
      showHands: true,
      face: { x: point.x, z: point.z },
      body: () => ({ lean: THREE.MathUtils.lerp(2, 38, low), crouch: 0.5 * low }),
      aim: () => ({ [`${side}Target`]: point })
    };
  }

  // 動作の定義を返す。動作でなければ null
  function resolve(id, params) {
    if (id === 'pickup') return pickup(params ?? {});
    if (id === 'reach') return reach(params ?? {});
    if (id === 'swing') return swing;
    if (id === 'inspect') return inspect;
    return null;
  }

  return { swing, swingFacing, inspect, pickup, reach, resolve, foregroundHandTarget };
}
