// 自分のアバターの姿勢の計算に渡す状態と、姿勢の適用
import { applyBodyPose } from '../avatar/pose.js';

//   character: 自分の Character を返す関数 / options: createPlayer の pose
export function createPlayerPose({
  hooks, actor, avatar, rig, hipY, heldAim, trackedHands, shownHands, firstPerson, isFirstPersonSwing, character, options
}) {
  // 姿勢の計算に渡す状態。pose.context() の値を加える（家具を持つ姿勢など）
  function poseContext() {
    const { movement, gait, sitState, emote } = character();
    const context = hooks.applyFilters('player:pose-context', {
      root: avatar.root,
      actor,
      rig: rig(),
      emote,
      crouch: movement.state.crouchBlend,
      deep: movement.state.deepCrouchBlend,
      prone: movement.state.proneBlend,
      tuck: movement.jumpTuck(),
      slope: gait.state.slope,
      floor: !!sitState.seat?.floor,
      sitHeight: sitState.hipHeight,
      hipY: hipY(),
      height: avatar.height,
      hands: trackedHands,
      local: true,
      firstPerson: firstPerson(),
      firstPersonSwing: isFirstPersonSwing(),
      heldAim: heldAim.value(),
      ...options.context?.()
    });
    return heldAim.manualActive() && !emote.id && !(context.heldRight > 0) && !context.carryPose
      ? { ...context, heldRight: 1, manualArm: true }
      : context;
  }
  // 参加者のアバターの姿勢に渡す状態。player:remote-pose-context で、受け取った動作（action）から項目を加える
  const remotePoseContext = (context, action) => hooks.applyFilters('player:remote-pose-context', context, action);
  // 姿勢を当てる。pose.apply で置き換えられる（相手のアバターにも使う）
  function applyPose(phase, walk, run, sprint, sit, dt, context = poseContext()) {
    if (context.local) shownHands.length = 0;
    const apply = options.apply ?? applyBodyPose;
    apply(phase, walk, run, sprint, sit, dt, { ...context, shownHands: context.local ? shownHands : null });
  }
  return { poseContext, remotePoseContext, applyPose };
}
