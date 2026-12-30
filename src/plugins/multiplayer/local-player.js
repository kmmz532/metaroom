// createPlayer の戻り値から、createMultiplayer に渡す既定の options（アバター・送る姿勢と動作・参加者の動かし方）を作る
import { getLocalBlinkClock } from '@metaroom/avatar/avatar-expression.js';
import {
  getActiveExpression,
  getAutoBlinkEnabled,
  getLocalExpressionInput
} from '@metaroom/avatar/avatar-expression-state.js';
import { createControllerFactory } from '../../avatar/avatar-controller.js';
import { clampHeldAim } from '../../avatar/held.js';
import { trackedHandsMessage } from '../../avatar/pose.js';
import { clampAvatarHeightScale } from '../../avatar/avatar-height.js';
import { validRide } from '../../world/entity/entity-session.js';

export function playerOptions(player) {
  return {
    avatar: player.avatar,
    isSharedEmote: player.isSharedEmote,
    createController: createControllerFactory(player),
    localState: () => ({
      pose: player.character.pose(),
      action: {
        ...player.character.action(),
        blink: getAutoBlinkEnabled(),
        blinkClock: getLocalBlinkClock(),
        expression: getActiveExpression(),
        look: Object.values(player.sharedLook()),
        hands: trackedHandsMessage(player.trackedHands),
        // カメラで追跡した表情と、カスタマイズした表情
        face: getLocalExpressionInput().face,
        avatarScale: player.avatar.heightScale
      }
    })
  };
}

// プレイヤーの座席・部屋・毎フレームの更新とつなぐ
export function connectPlayer(context, player, multiplayer) {
  const { hooks } = context;
  const { rooms } = player;
  let releaseRemoteRendering = null;
  let cancelRemoteBlinkWakeup = null;
  let remoteBlinkWakeupAt = null;
  function updateRemoteBlinkWakeup() {
    const delay = multiplayer.nextAutoBlinkIn?.();
    const deadline = Number.isFinite(delay) && delay >= 0 ? performance.now() + delay : null;
    if (deadline === null) {
      cancelRemoteBlinkWakeup?.();
      cancelRemoteBlinkWakeup = null;
      remoteBlinkWakeupAt = null;
    } else if (!cancelRemoteBlinkWakeup || Math.abs(deadline - remoteBlinkWakeupAt) > 24) {
      cancelRemoteBlinkWakeup?.();
      cancelRemoteBlinkWakeup = context.scheduleAt?.(deadline, 'remote-auto-blink') ?? null;
      remoteBlinkWakeupAt = deadline;
    }
  }
  hooks.on('multiplayer:state-received', () => {
    context.invalidate?.();
    updateRemoteBlinkWakeup();
  });
  hooks.on('player:update', (dt) => {
    const interpolating = multiplayer.update(dt);
    if (interpolating && !releaseRemoteRendering)
      releaseRemoteRendering = context.keepRendering?.('remote-presentation') ?? null;
    else if (!interpolating && releaseRemoteRendering) {
      releaseRemoteRendering();
      releaseRemoteRendering = null;
    }
    updateRemoteBlinkWakeup();
  }, { active: () => Boolean(releaseRemoteRendering) });
  updateRemoteBlinkWakeup();
  context.onDispose?.(() => {
    cancelRemoteBlinkWakeup?.();
    cancelRemoteBlinkWakeup = null;
    remoteBlinkWakeupAt = null;
    releaseRemoteRendering?.();
    releaseRemoteRendering = null;
  });
  // ほかの参加者が座っている椅子には座らない
  hooks.filter('player:seat-occupied', (taken, seat) => taken || multiplayer.isSeatOccupied(seat));
  // いる部屋を送り、表示していない部屋にいる参加者は隠す
  hooks.filter('multiplayer:action', (action) => ({ ...action, room: rooms.currentId() ?? null }));
  hooks.filter('multiplayer:receive-action', (action, raw) => ({
    ...action,
    room: typeof raw.room === 'string' && rooms.get(raw.room) ? raw.room : null
  }));
  // 電車など動く物に乗っている間は、その物から見た位置も送る。通信の遅れで、乗っている物から離れて見えないようにする
  const millimeters = (v) => Math.round(v * 1000) / 1000;
  hooks.filter('multiplayer:action', (action) => {
    const ride = context.entities?.ride?.();
    if (!ride) return action;
    const { id, yaw, position: { x, y, z } } = ride;
    return { ...action, ride: { id, yaw: millimeters(yaw), position: { x: millimeters(x), y: millimeters(y), z: millimeters(z) } } };
  });
  hooks.filter('multiplayer:receive-action', (action, raw) => {
    if (!validRide(raw.ride)) return action;
    const { id, yaw, position: { x, y, z } } = raw.ride;
    return { ...action, ride: { id, yaw, position: { x, y, z } } };
  });
  hooks.filter('multiplayer:locate', (place, action) => {
    const at = action?.ride && context.entities?.locate?.(action.ride);
    return at ? { position: at.position, heading: at.yaw } : place;
  });
  // 物を持つ腕の上げ具合（held）と向きを送り、参加者のアバターに当てる
  hooks.filter('multiplayer:action', (action) => {
    const { heldRight, heldAim, manualArm } = player.poseContext?.() ?? {};
    return heldRight > 0 ? { ...action, ...(manualArm ? {} : { held: Math.round(heldRight * 100) / 100 }), heldAim: clampHeldAim(heldAim).map((v) => Math.round(v * 100) / 100), ...(manualArm ? { manualArm: true } : {}) } : action;
  });
  hooks.filter('multiplayer:receive-action', (action, raw) => ({
    ...action,
    avatarScale: clampAvatarHeightScale(raw.avatarScale, 1),
    ...(Number.isFinite(raw.held) ? { held: Math.max(0, Math.min(1, raw.held)) } : {}),
    ...(raw.heldAim === undefined ? {} : { heldAim: clampHeldAim(raw.heldAim), ...(raw.manualArm === true ? { manualArm: true } : {}) })
  }));
  hooks.filter('player:remote-pose-context', (pose, action) => ({ ...pose, heldAim: action?.heldAim, ...(action?.held > 0 ? { heldRight: Math.max(pose.heldRight ?? 0, action.held) } : {}), ...(action?.manualArm === true ? { manualArm: true, heldRight: 1 } : {}) }));
  hooks.guard(
    'multiplayer:remote-visible',
    (remote) => !remote.action?.room || (rooms.get(remote.action.room)?.group?.visible ?? true)
  );
}
