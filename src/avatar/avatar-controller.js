// アバター1体の毎フレームの更新（姿勢・首の向き・表情・揺れもの）。自分のアバターにも、相手のアバターにも使う。
//
//   new AvatarController({ root, actor, rig, height, humanoid, resolveEmote, local })
//     resolveEmote(id, params): 相手のエモートの定義を返す
//     local: 自分のアバターのときに渡す { context(), lookTarget(), look, vrm() }
//       context(): applyBodyPose に渡す姿勢の状態 / lookTarget(): 首の向き { yaw, pitch } / look: 首の向きの状態 / vrm(): 表示中の VRM
//
// update(dt, { pose, action, actionAge }) の pose は
//   [sit, crouch, deep, prone, walk, run, sprint, phase]（相手は受け取った値、自分は crouch などを context から読む）
// 自分と相手で違うのは入力（context・表情・視線の値）とモデルの更新方法だけとし、手順は update にまとめる。
// floorLift は、伏せた体が床に沈まないよう持ち上げた量（m）
import { reducedMotion } from '../reduced-motion.js';
import {
  createExpressionController,
  extrapolateBlinkClock,
  getLocalBlinkClock
} from '@metaroom/avatar/avatar-expression.js';
import {
  collectMorphTargets,
  getLocalExpressionBindings,
  getLocalExpressionInput
} from '@metaroom/avatar/avatar-expression-state.js';
import { createSharedExpressions, createSharedSprings } from '@metaroom/avatar/avatar-vrm-runtime.js';
import {
  applyBodyPose,
  emoteBlend,
  keepAboveFloor,
  rigHipY,
  updateAvatarHeadLook,
  updateRemoteHandTargets
} from './pose.js';
import { AnxiousEyes, gazeAngles, gazeStrength } from './anxious-eyes.js';
import { createSharedGaze, gazeSampleTime } from './shared-gaze.js';
import { isAutoBlinking, nextAutoBlinkIn } from './blink-schedule.js';

// Invalid transforms can reach the renderer through imported avatars or runtime animation.
// Validate the complete rig before asking Three.js to compose world matrices.
function sanitizeTransformTree(root) {
  if (!root?.isObject3D) return;
  const objects = new Set();
  for (let object = root; object; object = object.parent) objects.add(object);
  root.traverse(object => objects.add(object));
  for (const object of objects) {
    if (!Number.isFinite(object.position.x)) object.position.x = 0;
    if (!Number.isFinite(object.position.y)) object.position.y = 0;
    if (!Number.isFinite(object.position.z)) object.position.z = 0;
    if (![object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w].every(Number.isFinite)) object.quaternion.identity();
    if (!Number.isFinite(object.scale.x)) object.scale.x = 1;
    if (!Number.isFinite(object.scale.y)) object.scale.y = 1;
    if (!Number.isFinite(object.scale.z)) object.scale.z = 1;
    if (object.matrixAutoUpdate === false && !object.matrix.elements.every(Number.isFinite)) object.matrix.identity();
    if (object.morphTargetInfluences)
      for (let i = 0; i < object.morphTargetInfluences.length; i++)
        if (!Number.isFinite(object.morphTargetInfluences[i])) object.morphTargetInfluences[i] = 0;
  }
  root.updateWorldMatrix(true, true);
}
// 毎フレーム全ノードを調べるため、配列や関数を作らずに調べる。
// 有限でない値が1つでもあれば、差し引きしても 0 にならない（NaN になる）
function hasFiniteTransform(object) {
  const { position: p, quaternion: q, scale: s, morphTargetInfluences: morphs } = object;
  if ((p.x - p.x) + (p.y - p.y) + (p.z - p.z) + (q.x - q.x) + (q.y - q.y) + (q.z - q.z) + (q.w - q.w) +
      (s.x - s.x) + (s.y - s.y) + (s.z - s.z) !== 0) return false;
  if (object.matrixAutoUpdate === false && !hasFiniteElements(object.matrix.elements)) return false;
  return !morphs || hasFiniteElements(morphs);
}
function hasFiniteElements(values) {
  for (let i = 0; i < values.length; i++) if (!Number.isFinite(values[i])) return false;
  return true;
}
function hasFiniteSubtree(object) {
  if (!hasFiniteTransform(object)) return false;
  const { children } = object;
  for (let i = 0; i < children.length; i++) if (!hasFiniteSubtree(children[i])) return false;
  return true;
}
function hasFiniteTransformTree(root) {
  if (!root?.isObject3D) return false;
  for (let object = root.parent; object; object = object.parent) if (!hasFiniteTransform(object)) return false;
  return hasFiniteSubtree(root);
}

const MOTION_EPSILON = 1e-5;
const UV_ANIMATION_SPEEDS = [
  'uvAnimationScrollXSpeedFactor',
  'uvAnimationScrollYSpeedFactor',
  'uvAnimationRotationSpeedFactor'
];

// Capture visible transforms and expression outputs to know when a remote avatar has settled.
function createMotionTracker(root, animatedMaterials = []) {
  const objects = [];
  const morphs = [];
  const materials = new Set(animatedMaterials);
  root?.traverse((object) => {
    objects.push(object);
    if (object.morphTargetInfluences) morphs.push(object.morphTargetInfluences);
    for (const material of [].concat(object.material || [])) if (material) materials.add(material);
  });
  const valueCount =
    objects.length * 10 +
    morphs.reduce((count, influences) => count + influences.length, 0) +
    materials.size;
  const previous = new Float64Array(valueCount);

  const sample = (compare) => {
    let index = 0;
    let changed = false;
    const record = (value) => {
      const current = Number.isFinite(value) ? value : 0;
      if (compare && Math.abs(current - previous[index]) > MOTION_EPSILON) changed = true;
      previous[index++] = current;
    };
    for (const object of objects) {
      record(object.position.x);
      record(object.position.y);
      record(object.position.z);
      record(object.quaternion.x);
      record(object.quaternion.y);
      record(object.quaternion.z);
      record(object.quaternion.w);
      record(object.scale.x);
      record(object.scale.y);
      record(object.scale.z);
    }
    for (const influences of morphs) for (const weight of influences) record(weight);
    for (const material of materials) record(material.opacity);
    return changed;
  };

  sample(false);
  const track = () => sample(true);
  track.hasAnimatedUv = () => hasAnimatedUv(materials);
  return track;
}

function hasAnimatedUv(materials) {
  for (const material of materials) {
    for (const key of UV_ANIMATION_SPEEDS)
      if (Number.isFinite(material[key]) && Math.abs(material[key]) > MOTION_EPSILON) return true;
  }
  return false;
}

// ほかの参加者・AIのアバターの AvatarController を作る関数を返す。エモートの定義と姿勢の付け方は、自分のもの（createPlayer の戻り値）を使う
export const createControllerFactory = ({ resolveEmote, applyPose, remotePoseContext }) =>
  ({ root, actor, rig, height, humanoid, animatedMaterials }) =>
    new AvatarController({
      root,
      actor: actor || root,
      rig,
      height,
      humanoid,
      animatedMaterials,
      resolveEmote,
      applyPose,
      remoteContext: remotePoseContext
    });

export class AvatarController {
  constructor({
    root,
    actor = root,
    rig = null,
    height = 1.6,
    humanoid = null,
    resolveEmote = () => null,
    local = null,
    applyPose = applyBodyPose,
    remoteContext = (context) => context,
    animatedMaterials = []
  } = {}) {
    this.root = root;
    this.actor = actor;
    this.rig = rig;
    this.height = height;
    this.local = local;
    this.humanoid = humanoid;
    this.resolveEmote = resolveEmote;
    this.applyPose = applyPose;
    this.remoteContext = remoteContext;
    this.hands = {};
    this.eyes = new AnxiousEyes();
    this.look = local ? local.look : { yaw: 0, pitch: 0 };
    this.sharedExpressions = local ? null : createSharedExpressions(root);
    this.sharedGaze = local ? null : createSharedGaze(root,this.sharedExpressions?.expressionManager,humanoid);
    this.gazeTime=0;
    this.floorLift = 0;
    this.springs = local ? null : createSharedSprings(root);
    this.springPosition = null;
    this.springRotation = null;
    this.springModel = null;
    this.expressionTargets = local ? null : this.sharedExpressions?.targets || collectMorphTargets(root);
    this.expression = local ? null : createExpressionController(this.expressionTargets, this.sharedExpressions);
    this.animatedMaterials = [...animatedMaterials];
    this.motionRoot = root;
    this.trackMotion = createMotionTracker(root, this.animatedMaterials);
    this.lastAction = null;
    this.lastActionAge = 0;
    this.blinkSchedule = { seed: null, at: null, lastTime: -Infinity };
  }

  blinkClock(actionAge = this.lastActionAge) {
    if (this.local) {
      const input = getLocalExpressionInput();
      return input.blink ? { clock: getLocalBlinkClock(), age: 0 } : null;
    }
    if (!this.lastAction || this.lastAction.blink === false || !this.lastAction.blinkClock)
      return null;
    return { clock: this.lastAction.blinkClock, age: Math.max(0, Number.isFinite(actionAge) ? actionAge : 0) };
  }

  isAutoBlinking(actionAge = this.lastActionAge) {
    const input = this.blinkClock(actionAge);
    return Boolean(input && this.expressionTargets?.has('blink') && isAutoBlinking(input.clock, input.age));
  }

  nextAutoBlinkIn(actionAge = this.lastActionAge) {
    const input = this.blinkClock(actionAge);
    if (!input || !this.expressionTargets?.has('blink')) {
      this.blinkSchedule = { seed: null, at: null, lastTime: -Infinity };
      return null;
    }
    const sampleTime = input.clock[1] + input.age * 1000;
    const schedule = this.blinkSchedule;
    if (
      schedule.seed !== input.clock[0] ||
      !Number.isFinite(schedule.at) ||
      sampleTime >= schedule.at ||
      sampleTime < schedule.lastTime - 1000
    ) {
      const delay = nextAutoBlinkIn(input.clock, input.age);
      schedule.seed = input.clock[0];
      schedule.at = delay === null ? null : sampleTime + delay;
    }
    schedule.lastTime = sampleTime;
    return Number.isFinite(schedule.at) ? Math.max(0, schedule.at - sampleTime) : null;
  }

  getPoseContext(action, pose, actionAge) {
    if (this.local) return this.local.context();
    const [, crouch, deep, prone] = pose;
    updateRemoteHandTargets(this.hands, action.hands);
    const def = this.resolveEmote(action.id, action.params || {});
    const t = (action.t || 0) + Math.max(0, actionAge);
    const active = def && t < def.duration;
    const blend = active ? emoteBlend(def, t) : 0;
    return this.remoteContext({
      root: this.root,
      actor: this.actor,
      rig: this.rig,
      hands: this.hands,
      height: this.height,
      hipY: rigHipY(this.rig, this.height),
      crouch,
      deep,
      prone,
      tuck: action.tuck || 0,
      slope: action.slope || 0,
      floor: action.floor,
      sitHeight: action.sitHeight,
      carry: action.carry,
      emote: { id: active ? action.id : null, def: active ? def : null, t, blend, params: action.params, prone }
    }, action);
  }

  update(dt, { pose, action = {}, actionAge = 0 } = {}) {
    if (!this.local) {
      this.lastAction = action;
      this.lastActionAge = Math.max(0, Number.isFinite(actionAge) ? actionAge : 0);
    }
    const context = this.local ? this.local.context() : pose ? this.getPoseContext(action, pose, actionAge) : null;
    // The local avatar model can be loaded or replaced after the Player is created.
    // Rebuild the motion snapshot when that root changes so local emotes and expressions
    // participate in the same activity contract as remote avatars.
    if (context?.root && context.root !== this.motionRoot) {
      this.motionRoot = context.root;
      this.trackMotion = createMotionTracker(context.root, this.animatedMaterials);
    }
    if (pose) {
      const [sit, , , , walk, run, sprint, phase] = pose;
      if (context.rig) {
        if (!context.local) {
          context.root.position.set(0, 0, 0);
          context.root.rotation.set(0, 0, 0);
        }
        this.applyPose(phase, walk, run, sprint, sit, dt, context);
        const target = this.local
          ? this.local.lookTarget()
          : { yaw: action.look?.[0] || 0, pitch: action.look?.[1] || 0 };
        updateAvatarHeadLook(this.look, target, dt, context);
      }
    }
    if (this.local) {
      // 自分のアバターは、読み込み直すたびに表情の対象が変わる
      const { targets, vrm } = getLocalExpressionBindings();
      if (this.expressionTargets !== targets || this.expressionVrm !== vrm) {
        this.expressionTargets = targets;
        this.expressionVrm = vrm;
        this.expression = createExpressionController(targets, vrm);
      }
    }
    const input = this.local
      ? { ...getLocalExpressionInput(), blinkClock: getLocalBlinkClock() }
      : {
          expression: action.expression,
          face: action.face || {},
          blink: action.blink !== false,
          blinkClock: extrapolateBlinkClock(action.blinkClock, actionAge)
        };
    this.expression.update(dt, input);
    if (!hasFiniteTransformTree(this.actor)) sanitizeTransformTree(this.actor);
    if (this.local) this.updateLocalModel(dt, context ?? this.local.context());
    else this.updateSharedModel(dt, action, actionAge);
    // Apply action-specific facial motion last: both the expression controller and the
    // shared/VRM runtime may write morph targets during their update steps above.
    const facialAction = context?.emote;
    // "face" is existing positional metadata ({ x, z }) used to turn toward a target.
    // Action-specific facial animation has its own function field to avoid that collision.
    if (typeof facialAction?.def?.facePose === 'function' && Number.isFinite(facialAction.t))
      facialAction.def.facePose(facialAction.t, context);
    // スキンと揺れものを反映した後に測る
    this.floorLift = context?.root && context.prone ? keepAboveFloor(context.root, context.actor, context.rig, context.floorY) : 0;
    const emoteActive = Boolean(
      facialAction?.def && Number.isFinite(facialAction.t) && facialAction.t < facialAction.def.duration
    );
    const gazeActive =
      !this.local && gazeStrength(action.hotelGaze ?? action.hotelFear ?? 0, reducedMotion.matches) > 0;
    return this.trackMotion() || emoteActive || gazeActive || this.trackMotion.hasAnimatedUv();
  }

  // 自分のアバター。VRM が持つ視線・表情・揺れものの処理に任せる
  updateLocalModel(dt, { root, actor, rig, anxiousGaze: gaze, firstPersonSwing }) {
    if (!hasFiniteTransformTree(actor)) return;
    const vrm = this.local.vrm?.() ?? null;
    const nativeGaze = this.eyes.updateVrm(dt, vrm, gaze);
    // 1人称で腕を振るときは、カメラを置いて腕の向きを決めた後に player.js が更新する
    if (!firstPersonSwing) this.updateNativeVrm(dt, actor, vrm);
    if (!nativeGaze)
      this.eyes.update(dt, root, vrm?.humanoid, actor, gaze, vrm?.humanoid?.getRawBoneNode?.('head') ?? rig?.head?.bone);
  }

  // 共通の揺れもの更新前処理。移動・旋回・モデル交換による不連続を検出する。
  updateNativeVrm(dt, actor, vrm) {
    if (!vrm) return;
    this.updateSpringRuntime(dt, actor, vrm.springBoneManager, step => vrm.update(step), vrm);
  }

  updateSpringRuntime(dt, actor, manager, update, model = manager) {
    if (!Number.isFinite(dt)) return false;
    const reset = this.prepareSpringFrame(actor, model);
    if (reset === null) return false;
    if (reset) manager?.reset?.();
    update(Math.min(Math.max(dt, 0), 0.05));
    if (!hasFiniteTransformTree(actor)) {
      sanitizeTransformTree(actor);
      manager?.reset?.();
      return false;
    }
    return true;
  }

  prepareSpringFrame(actor, model) {
    if (!hasFiniteTransformTree(actor)) return null;
    // 子の行列は、揺れものの更新（stabilizeSprings）が全体をそろえるため、ここでは actor までを求める
    actor.updateWorldMatrix(true, false);
    if (!hasFiniteElements(actor.matrixWorld.elements)) return null;
    const position = actor.getWorldPosition(this.springProbe || actor.position.clone());
    const rotation = actor.getWorldQuaternion(this.rotationProbe || actor.quaternion.clone());
    const reset = this.springModel !== model || !this.springPosition ||
      this.springPosition.distanceToSquared(position) > 0.25 ||
      !this.springRotation || this.springRotation.angleTo(rotation) > Math.PI / 3;
    if (reset) actor.updateWorldMatrix(false, true);
    this.springProbe = this.springPosition;
    this.rotationProbe = this.springRotation;
    this.springPosition = position;
    this.springRotation = rotation;
    this.springModel = model;
    return reset;
  }

  // 相手のアバター。共有用のモデルから作り直した視線・表情・揺れものを更新する
  updateSharedModel(dt, action, actionAge) {
    this.humanoid?.update(); // 直前に update が値を確かめている
    const reduced=reducedMotion.matches;
    const strength=gazeStrength(action.hotelGaze??action.hotelFear??0,reduced);
    this.gazeTime=strength>0?(gazeSampleTime(action.hotelGazeTime,actionAge)??this.gazeTime+Math.max(0,Math.min(dt,.1))):0;
    if(this.sharedGaze){
      const {yaw,pitch}=gazeAngles(this.gazeTime,strength);
      this.sharedGaze.applyYawPitch(yaw,pitch);
    }else this.eyes.update(dt,this.root,this.humanoid,this.actor,this.humanoid?0:strength,this.humanoid?.getRawBoneNode?.('head')??this.rig?.head?.bone,this.gazeTime);
    this.sharedExpressions?.expressionManager.update();
    if (this.springs) {
      this.updateSpringRuntime(dt, this.actor, this.springs, step => this.springs.update(step));
    }
  }
}
