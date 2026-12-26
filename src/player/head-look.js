// 自分のアバターの頭の向き。lookTarget は体に当てる向き、sharedLook はほかの参加者へ送る向きを返す
import * as THREE from 'three';
import { clampHeadLook, headLookToward } from '../avatar/pose.js';

//   headLook: 表示中の頭の向き / tracked.head: Webカメラで追跡した向き / lookAt: 見る位置を返す関数（省略可）
export function createHeadLook({
  hooks, camera, actor, avatar, view, firstPerson, display, tracked, emote, gait, prone, swingFacing, lookAt, headLook
}) {
  // 首の向き。1人称では共有する視線角度をそのまま自分の頭にも反映する。
  // これで右上のFace Mirrorと、ほかの参加者から見える頭の向きを一致させる。
  function lookTarget() {
    const bones = avatar.bones;
    if (!bones?.head) return { yaw: 0, pitch: 0 };
    // フック player:head-look（判定）で、カメラへの頭の追従を止められる（ペイント中など）
    if (!hooks.check('player:head-look')) return { yaw: 0, pitch: 0 };
    if (firstPerson()) return sharedLook();
    if (prone()) return { yaw: 0, pitch: 0 };
    const point = lookAt?.() ?? null;
    const target = point || (display.headLook && !emote().id ? camera.position : null);
    let look = { yaw: 0, pitch: 0 };
    if (tracked.head && !point && !emote().id)
      look = clampHeadLook(tracked.head.yaw, tracked.head.pitch);
    else if (emote().id === 'swing') look = { ...swingFacing };
    else if (target) look = headLookToward(bones, actor, target);
    const focus = emote().id === 'swing' ? 1 : 1 - gait().state.sprint * gait().state.walk;
    return { yaw: look.yaw * focus, pitch: look.pitch * focus };
  }
  // マルチプレイで送る顔の向き。1人称では自分の頭を動かさないため、視線（カメラの向き）から求める
  function sharedLook() {
    if (!firstPerson()) return { yaw: headLook.yaw, pitch: headLook.pitch };
    if (!avatar.bones?.head || prone()) return { yaw: 0, pitch: 0 };
    const wrap = (a) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
    const yaw = tracked.head ? tracked.head.yaw : display.headLook && hooks.check('player:head-look') ? wrap(view.state.yaw - actor.rotation.y) : 0;
    const pitch = tracked.head ? tracked.head.pitch : display.headLook && hooks.check('player:head-look') ? view.state.pitch : 0;
    return clampHeadLook(yaw, pitch);
  }
  return { lookTarget, sharedLook };
}
