// createPlayer の戻り値から、createMultiplayer に渡す既定の options（アバター・送る姿勢と動作・参加者の動かし方）を作る
import { getLocalBlinkClock } from '@metaroom/avatar/avatar-expression.js';
import {
  getActiveExpression,
  getAutoBlinkEnabled,
  getLocalExpressionInput
} from '@metaroom/avatar/avatar-expression-state.js';
import { AvatarController } from '../../avatar/avatar-controller.js';
import { trackedHandsMessage } from '../../avatar/pose.js';

export function playerOptions(player) {
  const { movement, sitState, gait, emote } = player;
  return {
    avatar: player.avatar,
    isSharedEmote: player.isSharedEmote,
    // 参加者のアバターにも、自分と同じエモートの定義と姿勢の付け方（createPlayer の pose.apply）を使う
    createController: ({ root, actor, rig, height, humanoid }) =>
      new AvatarController({
        root,
        actor: actor || root,
        rig,
        height,
        humanoid,
        resolveEmote: player.resolveEmote,
        applyPose: player.applyPose,
        remoteContext: player.remotePoseContext
      }),
    localState: () => ({
      pose: [
        sitState.blend,
        movement.state.crouchBlend,
        movement.state.deepCrouchBlend,
        movement.state.proneBlend,
        gait.state.walk,
        gait.state.run,
        gait.state.sprint,
        gait.state.cycle
      ],
      action: {
        steps: Math.floor(gait.state.cycle / Math.PI) >>> 0,
        id: emote.id,
        params: emote.params,
        t: emote.t,
        blend: emote.blend,
        floor: Boolean(sitState.seat?.floor),
        tuck: movement.jumpTuck(),
        blink: getAutoBlinkEnabled(),
        blinkClock: getLocalBlinkClock(),
        expression: getActiveExpression(),
        look: Object.values(player.sharedLook()),
        hands: trackedHandsMessage(player.trackedHands),
        // カメラで追跡した表情と、カスタマイズした表情
        face: getLocalExpressionInput().face
      }
    })
  };
}

// プレイヤーの座席・エリア・毎フレームの更新とつなぐ
export function connectPlayer({ hooks }, player, multiplayer) {
  const { areas } = player;
  hooks.on('player:update', (dt) => multiplayer.update(dt));
  // ほかの参加者が座っている椅子には座らない
  hooks.filter('player:seat-occupied', (taken, seat) => taken || multiplayer.isSeatOccupied(seat));
  // いるエリアを送り、表示していないエリアにいる参加者は隠す
  hooks.filter('multiplayer:action', (action) => ({ ...action, area: areas.currentId() ?? null }));
  hooks.filter('multiplayer:receive-action', (action, raw) => ({
    ...action,
    area: typeof raw.area === 'string' && areas.get(raw.area) ? raw.area : null
  }));
  hooks.guard(
    'multiplayer:remote-visible',
    (remote) => !remote.action?.area || (areas.get(remote.action.area)?.group?.visible ?? true)
  );
}
