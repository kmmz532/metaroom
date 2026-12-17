// アバター1体の毎フレームの更新（姿勢・首の向き・表情・揺れもの）。自分のアバターにも、相手のアバターにも使う。
//
//   new AvatarController({ root, actor, rig, height, humanoid, resolveEmote, local })
//     resolveEmote(id, params): 相手のエモートの定義を返す
//     local: 自分のアバターのときに渡す { context(), lookTarget(), look }
//       context(): applyBodyPose に渡す姿勢の状態 / lookTarget(): 首の向き { yaw, pitch } / look: 首の向きの状態
//
// update(dt, { pose, action, actionAge }) の pose は
//   [sit, crouch, deep, prone, walk, run, sprint, phase]（相手は受け取った値、自分は crouch などを context から読む）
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
import { applyBodyPose, updateAvatarHeadLook, updateRemoteHandTargets } from './pose.js';
import { AnxiousEyes, anxiousGaze } from './anxious-eyes.js';
import { createSharedGaze, gazeSampleTime } from './shared-gaze.js';
import { MathUtils } from 'three';

export class AvatarController {
  constructor({
    root,
    actor = root,
    rig = null,
    height = 1.6,
    humanoid = null,
    resolveEmote = () => null,
    local = null,
    applyPose = applyBodyPose
  } = {}) {
    this.root = root;
    this.actor = actor;
    this.rig = rig;
    this.height = height;
    this.local = local;
    this.humanoid = humanoid;
    this.resolveEmote = resolveEmote;
    this.applyPose = applyPose;
    this.hands = {};
    this.eyes = new AnxiousEyes();
    this.look = local ? local.look : { yaw: 0, pitch: 0 };
    this.sharedExpressions = local ? null : createSharedExpressions(root);
    this.sharedGaze = local ? null : createSharedGaze(root,this.sharedExpressions?.expressionManager);
    this.gazeTime=0;
    this.springs = local ? null : createSharedSprings(root);
    this.springPosition = null;
    this.expression = local
      ? null
      : createExpressionController(
          this.sharedExpressions?.targets || collectMorphTargets(root),
          this.sharedExpressions
        );
  }

  getPoseContext(action, pose, actionAge) {
    if (this.local) return this.local.context();
    const [, crouch, deep, prone] = pose;
    updateRemoteHandTargets(this.hands, action.hands);
    const def = this.resolveEmote(action.id, action.params || {});
    const t = (action.t || 0) + Math.max(0, actionAge);
    const active = def && t < def.duration;
    const fade = def?.blendTime || 0.25;
    const blend = active ? Math.max(0, Math.min(1, t / fade, (def.duration - t) / fade)) : 0;
    return {
      root: this.root,
      actor: this.actor,
      rig: this.rig,
      hands: this.hands,
      height: this.height,
      hipY: this.rig?.hipY || 0.8,
      crouch,
      deep,
      prone,
      tuck: action.tuck || 0,
      floor: action.floor,
      carry: action.carry,
      heldRight: action.hotelLightDraw ?? Number(action.hotelLight === true),
      tremor: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : action.hotelFear,
      emote: { id: active ? action.id : null, def: active ? def : null, t, blend, params: action.params, prone }
    };
  }

  update(dt, { pose, action = {}, actionAge = 0 } = {}) {
    if (pose) {
      const context = this.getPoseContext(action, pose, actionAge);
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
    this.humanoid?.update();
    if(!this.local){
      const reduced=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
      const strength=Math.min(1,Math.max(0,action.hotelGaze??action.hotelFear??0))*(reduced ? .20 : .48);
      this.gazeTime=strength>0?(gazeSampleTime(action.hotelGazeTime,actionAge)??this.gazeTime+Math.max(0,Math.min(dt,.1))):0;
      if(this.sharedGaze){
        const {yaw,pitch}=anxiousGaze(this.gazeTime,strength);
        this.sharedGaze.applyYawPitch(MathUtils.radToDeg(yaw),MathUtils.radToDeg(pitch));
        // Expression-based eye rigs can reach their extreme at only a few degrees.
        const manager=this.sharedExpressions?.expressionManager;
        for(const name of ['lookLeft','lookRight','lookUp','lookDown']){
          const weight=manager?.getValue(name);
          if(Number.isFinite(weight)&&weight>.45)manager.setValue(name,.45);
        }
      }else this.eyes.update(dt,this.root,this.humanoid,this.actor,strength,this.humanoid?.getRawBoneNode?.('head')??this.rig?.head?.bone,this.gazeTime);
    }
    this.sharedExpressions?.expressionManager.update();
    if (this.springs) {
      // 毎フレームの割り当てを避けるため、前回と今回の位置のベクトルを入れ替えて使用する
      const position = this.actor.getWorldPosition(this.springProbe || this.actor.position.clone());
      const reset = !this.springPosition || this.springPosition.distanceToSquared(position) > 0.5 * 0.5;
      this.springProbe = this.springPosition;
      this.springPosition = position;
      if (reset) {
        this.actor.updateMatrixWorld(true);
        this.springs.reset();
      } else this.springs.update(dt);
    }
  }
}
