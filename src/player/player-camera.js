// 自分の視点のカメラを、目の高さ・部屋の範囲・写真モードに合わせて毎フレーム置く
import * as THREE from 'three';
import { avatarPartPosition } from './view-camera.js';

//   options: createPlayer の view / movesCamera: 写真モードで移動キーがカメラを動かすか / maxPhotoHeight: カメラを上げられる高さ
export function createPlayerCamera({
  hooks, actor, avatar, rig, rooms, view, photo, keyboard, emote, movement, playerInput, firstPerson, hipY, bounds,
  ceiling, ceilingAt, clampCamera, movesCamera, floorLift, options, maxPhotoHeight
}) {
  // カメラは、今いる部屋の範囲（camera.margin だけ外まで）に収める。部屋がなければ bounds の少し内側
  let cameraDt = 0;
  const ground = () => Math.min(0, actor.position.y); // 地下では、足元の高さを床とみなす
  const defaultClamp = (pos) => {
    if (movement.leavesRoom()) return;
    if (rooms.current()) {
      const b = rooms.cameraBounds(cameraDt);
      pos.x = THREE.MathUtils.clamp(pos.x, b.minX, b.maxX);
      pos.z = THREE.MathUtils.clamp(pos.z, b.minZ, b.maxZ);
      pos.y = THREE.MathUtils.clamp(pos.y, ground() + 0.1, ceilingAt(actor.position) - 0.1);
      return;
    }
    const b = bounds();
    pos.x = THREE.MathUtils.clamp(pos.x, b.minX + 0.1, b.maxX - 0.1);
    pos.z = THREE.MathUtils.clamp(pos.z, b.minZ + 0.1, b.maxZ - 0.1);
    pos.y = THREE.MathUtils.clamp(pos.y, ground() + 0.1, ceiling - 0.1);
  };
  // フック camera:clamp（書き換え）: 部屋より狭い範囲（乗り物の中など）に収める
  const clamp = (pos) => {
    (clampCamera ?? defaultClamp)(pos);
    hooks.applyFilters('camera:clamp', pos, eye);
  };
  const eye = new THREE.Vector3();
  // 体の部分の位置。顔（目の高さ）は、頭のボーン（首の付け根の近く）より少し上とする
  const partPosition = (part) => avatarPartPosition(rig(), avatar.height, part);
  // 目の高さ（しゃがむ・伏せると下がる）から、視点ごとにカメラを置く。
  // 写真モードでは、ジャンプ・スニークのキーでカメラを上下に動かす（床から天井の手前まで）。
  // ほかのアバターを写す画面では、間に立つ自分のアバターを隠す。
  // view.hideAvatar() が true の間はアバターを隠し、view.override(dt) が true を返せばカメラを置かない
  function updateCamera(dt) {
    cameraDt = dt;
    playerInput?.updateViewButton();
    playerInput?.updateTouchButtons();
    if (avatar.root) avatar.root.visible = !firstPerson() && !view.isFramingOther() && !options.hideAvatar?.() && hooks.check('view:avatar');
    // 視点の高さは固定の「身長×0.9」ではなく、実際の頭ボーンから求める。
    // しゃがみ・ジャンプ・着席・うつ伏せ・身長変更・アバター固有の頭の位置に追従する。
    const face = partPosition('face');
    let eyeY;
    if (face) {
      eye.copy(face);
      eyeY = eye.y - actor.position.y;
    } else {
      const crouchDrop = avatar.root ? Math.min(0, avatar.root.position.y - floorLift()) : 0;
      const prone = THREE.MathUtils.smoothstep(movement.state.proneBlend, 0, 1);
      eyeY = THREE.MathUtils.lerp(avatar.height * 0.9 + crouchDrop, 0.26, prone) + floorLift();
      const headForward = firstPerson() ? (avatar.height * 0.9 - hipY()) * prone : 0;
      eye.set(
        actor.position.x + Math.sin(actor.rotation.y) * headForward,
        actor.position.y + eyeY,
        actor.position.z + Math.cos(actor.rotation.y) * headForward
      );
    }
    if (photo.state.active) {
      const base = actor.position.y + eyeY;
      // photo.maxHeight: カメラを上げられる高さ（m）。省略すると天井の 0.2 m 下
      const top = maxPhotoHeight ?? (Number.isFinite(ceiling) ? ceiling - 0.2 : base + 2);
      photo.lift(
        movesCamera() ? Number(keyboard.bindingHeld('jump')) - Number(keyboard.bindingHeld('sneak')) : 0,
        dt,
        ground() + 0.15 - base,
        top - base
      );
    }
    eye.x += photo.state.shift.x;
    eye.y += photo.state.lift;
    eye.z += photo.state.shift.z;
    // フック view:override（書き換え）: プラグインがカメラを置いたときは true を返す（モニターの前へ寄せるなど）
    if (options.override?.(dt) || hooks.applyFilters('view:override', false, dt)) return;
    // 1人称で拾う物などを見る動作の間は、視線をそちらへ寄せる
    const target = firstPerson() && !photo.state.active && emote.def?.viewTarget?.();
    view.update({
      head: eye,
      baseY: actor.position.y + photo.state.lift,
      height: avatar.height,
      partPosition,
      focus: target ? { target, weight: emote.blend * (emote.def.viewWeight?.(emote.t) ?? 1) } : null,
      clamp
    });
  }
  return { updateCamera };
}
