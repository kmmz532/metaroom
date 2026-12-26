// 視点（1人称・2人称・3人称）のカメラ。視野角・ズーム・向きを持ち、毎フレーム頭の位置からカメラを置く。
//
//   createViewCamera({ camera, actor, ceiling, firstPersonFovKey })
//     actor: アバターの向きを持つ親（2人称へ切り替えるとき、カメラをその正面に回す）
//     ceiling: 2人称のカメラの高さの上限
//     firstPersonFovKey: 1人称の視野角を保存する名前（prefs.js）
//
// 2人称・3人称のカメラは、視野角を狭めた分だけ離し、写る大きさを保つ
import * as THREE from 'three';
import { loadPref, savePref } from '../prefs.js';

export const VIEW = { FIRST: 1, SECOND: 2, THIRD: 3 };

// 視点ごとの垂直視野角。広角ほど顔の中央（鼻先）が大きく写り、輪郭が引き伸ばされる。
// 顔を見る2人称は35°、追従する3人称は45°とし、視野角を狭めた分だけカメラを離して写る大きさを保つ
const REFERENCE_VFOV = 60; // distance はこの視野角での距離として扱う
const MIN_HFOV = 60; // 縦長画面でも水平視野角がこの値を下回らないよう、垂直視野角を広げる（上限90°）
const PORTRAIT_MIN_DISTANCE = 1.35;
const FIRST_PERSON_PITCH_MIN = -1.15;
const FIRST_PERSON_PITCH_MAX = 1.25;
const ORBIT_PITCH_LIMIT = Math.PI / 2 - 0.02;
// ズーム: 顔に近づきすぎる手前でカメラを止め、それ以降は投影を拡大する
const DISTANCE_MIN = 0.35;
const DISTANCE_MAX = 4.2;

// 体を見ながら操作する画面で見る部分。y は中心の高さ、span は写す範囲（どちらも身長に対する割合）
export const BODY_PARTS = {
  full: { y: 0.56, span: 1.36 },
  upper: { y: 0.76, span: 0.75 },
  face: { y: 0.85, span: 0.34 },
  feet: { y: 0.2, span: 0.6 },
  leftHand: { y: 0.45, span: 0.25 },
  rightHand: { y: 0.45, span: 0.25 }
};

// Shared by local and companion avatars; use the rig's actual world coordinates.
export function avatarPartPosition(rig, height, part) {
  const bone = part === 'face' ? rig?.head?.bone : rig?.[part];
  if (!bone?.isObject3D) return null;
  const position = bone.getWorldPosition(new THREE.Vector3());
  if (part === 'face') position.y += height * 0.05;
  return position;
}

export function createViewCamera({ camera, actor, ceiling = Infinity, firstPersonFovKey = 'first-person-fov' }) {
  const vfov = { [VIEW.FIRST]: 60, [VIEW.SECOND]: 35, [VIEW.THIRD]: 45 };
  vfov[VIEW.FIRST] = loadPref(firstPersonFovKey, 60, (v) => v >= 50 && v <= 90, { share: 'first-person-fov' });
  const state = { mode: VIEW.THIRD, yaw: Math.PI, pitch: 0.08, distance: 2.45 };
  let viewVfov = vfov[VIEW.THIRD];
  let zoomFovScale = 1; // 1人称のズーム倍率（視野角を狭めて拡大）

  const requestedDistance = () => (state.mode === VIEW.SECOND ? Math.min(state.distance, 1.8) : state.distance);
  // 視野角を狭めた分、同じ大きさに写るようカメラを離す倍率
  const fovDistanceScale = (fov = camera.fov) =>
    Math.tan(THREE.MathUtils.degToRad(REFERENCE_VFOV / 2)) / Math.tan(THREE.MathUtils.degToRad(fov / 2));
  const orbitDistance = (fov = camera.fov) =>
    Math.max(requestedDistance(), PORTRAIT_MIN_DISTANCE / fovDistanceScale(fov));
  // カメラがどれだけ寄っているか（距離 1.2 m 以上で 0、0.35 m で 1）。寄るほど注視点を顔へ近づける
  const closeUp = () => THREE.MathUtils.clamp((1.2 - state.distance) / 0.85, 0, 1);

  function updateFov() {
    const aspect = window.innerWidth / window.innerHeight;
    const vFromH = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(MIN_HFOV / 2)) / aspect));
    camera.aspect = aspect;
    camera.fov = Math.min(90, Math.max(viewVfov, vFromH)) * zoomFovScale;
    camera.zoom = state.mode === VIEW.FIRST ? 1 : orbitDistance() / requestedDistance();
    camera.updateProjectionMatrix();
  }
  function setPitch(value) {
    const orbit = state.mode !== VIEW.FIRST;
    state.pitch = THREE.MathUtils.clamp(
      value,
      orbit ? -ORBIT_PITCH_LIMIT : FIRST_PERSON_PITCH_MIN,
      orbit ? ORBIT_PITCH_LIMIT : FIRST_PERSON_PITCH_MAX
    );
    return state.pitch;
  }
  function setMode(mode) {
    if (mode !== VIEW.FIRST) zoomFovScale = 1;
    viewVfov = vfov[mode];
    // 2人称は正面から、ほかは背後から見るため、2人称への出入りではカメラの向きをアバターの向きに合わせ直す
    if ((mode === VIEW.SECOND) !== (state.mode === VIEW.SECOND)) state.yaw = actor.rotation.y;
    state.mode = mode;
    updateFov();
    setPitch(state.pitch);
  }
  function zoom(factor) {
    if (state.mode === VIEW.FIRST) zoomFovScale = THREE.MathUtils.clamp(zoomFovScale * factor, 0.3, 1);
    else state.distance = THREE.MathUtils.clamp(state.distance * factor, DISTANCE_MIN, DISTANCE_MAX);
    updateFov();
  }
  function setFirstPersonFov(value) {
    vfov[VIEW.FIRST] = value;
    savePref(firstPersonFovKey, value);
    if (state.mode === VIEW.FIRST) {
      viewVfov = value;
      updateFov();
    }
  }
  // ---- 体を見ながら操作する画面（ui/side-dialog.js）の間の写し方 ----
  // 2人称で、画面の端を覆う画面（右 right px、下 bottom px）を避けて写す。null で元に戻す
  let frame = null; // { right, bottom, y, span, offset, part }
  let bodyTarget = null; // optional live provider for an avatar other than the local player
  let savedPitch = 0;
  let pixel = 0; // 1 px が表す長さ（身長に対する割合）
  function setBodyFrame(cover) {
    if (cover) {
      if (!frame) {
        savedPitch = state.pitch;
        setPitch(0.05);
        frame = { ...BODY_PARTS.full, offset: new THREE.Vector3() };
      }
      Object.assign(frame, { right: 0, bottom: 0 }, cover);
      return;
    }
    if (!frame) return;
    frame = null;
    camera.clearViewOffset();
    updateFov();
    setPitch(savedPitch);
  }
  // 見る部分（BODY_PARTS の名前）
  function focusBody(part) {
    if (!frame) return;
    Object.assign(frame, { part, ...BODY_PARTS[part] });
    frame.offset.set(0, 0, 0);
  }
  // 見る位置を、画面の上でのドラッグと同じ向きに動かす（px）
  function panBody(dx, dy) {
    if (!frame) return;
    const x = THREE.MathUtils.clamp(dx * pixel, -1, 1);
    frame.offset.x -= Math.cos(state.yaw) * x;
    frame.offset.z += Math.sin(state.yaw) * x;
    frame.offset.clampLength(0, 2);
    frame.y = THREE.MathUtils.clamp(frame.y + dy * pixel, -0.5, 2);
  }
  // 画面の位置 (x, y) に見えているものを動かさずに、写す範囲を変える
  function zoomBody(factor, x, y) {
    if (!frame) return;
    const span = THREE.MathUtils.clamp(frame.span * factor, 0.04, 4);
    const ratio = span / frame.span - 1;
    frame.span = span;
    panBody((x - (window.innerWidth - frame.right) / 2) * ratio, (y - (window.innerHeight - frame.bottom) / 2) * ratio);
    pixel *= ratio + 1;
  }
  // カメラを見る位置の周りに置き、写す範囲は視野角で決める（壁際でカメラを離せないときも、同じ範囲が写る）
  function placeBodyCamera({ head, baseY, height, partPosition, clamp }) {
    const { innerWidth: w, innerHeight: h } = window;
    // 顔と手の位置はモデルと姿勢によって異なるため、ボーンの位置から求める
    const at = frame.part && partPosition(frame.part);
    if (at) {
      frame.y = (at.y - baseY) / height;
      frame.offset.set(at.x - head.x, 0, at.z - head.z).divideScalar(height);
    }
    frame.part = null;
    const center = tmpFocus.copy(frame.offset).multiplyScalar(height);
    center.x += head.x;
    center.z += head.z;
    center.y = baseY + frame.y * height;
    // 編集中の FOV は投影だけに使う。前フレームの FOV で距離を変えると、広角でカメラ位置が振動する。
    const portraitFov = vfov[VIEW.SECOND];
    const distance = orbitDistance(portraitFov) * fovDistanceScale(portraitFov);
    const horizontal = distance * Math.cos(state.pitch);
    tmpCam.set(
      center.x + Math.sin(state.yaw) * horizontal,
      center.y + Math.sin(state.pitch) * distance,
      center.z + Math.cos(state.yaw) * horizontal
    );
    clamp(tmpCam);
    camera.position.copy(tmpCam);
    const visible = frame.span * Math.max(h / Math.max(1, h - frame.bottom), h / Math.max(1, w - frame.right));
    pixel = visible / h;
    const reach = (visible * height) / 2 / Math.max(0.3, tmpCam.distanceTo(center));
    camera.fov = Math.min(110, THREE.MathUtils.radToDeg(2 * Math.atan(reach)));
    camera.zoom = 1;
    camera.aspect = w / h;
    camera.setViewOffset(w, h, frame.right / 2, frame.bottom / 2, w, h);
    camera.lookAt(center);
  }
  // 1人称で見ている向き
  const lookDirection = (target) =>
    target.set(
      Math.sin(state.yaw) * Math.cos(state.pitch),
      -Math.sin(state.pitch),
      Math.cos(state.yaw) * Math.cos(state.pitch)
    );

  const tmpCam = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpFocus = new THREE.Vector3();
  // head: 目の位置。baseY: 注視点の高さの基準（足元）。height: 身長。
  // focus: 1人称で視線を寄せる先（{ target, weight }）。clamp(position): カメラの位置を範囲に収める
  // partPosition(part): 体の部分（face・leftHand・rightHand）の位置（世界座標）。なければ null
  function update({ head, baseY, height, partPosition = () => null, focus = null, clamp = () => {} }) {
    if (frame && state.mode === VIEW.SECOND) {
      const target = bodyTarget?.();
      if (bodyTarget && !target) return; // do not jump to the player if the target disappears
      placeBodyCamera(target ? { ...target, clamp: target.clamp ?? clamp } : { head, baseY, height, partPosition, clamp });
      return;
    }
    if (state.mode === VIEW.FIRST) {
      camera.position.copy(head);
      lookDirection(tmpDir);
      if (focus?.target) tmpDir.lerp(tmpFocus.copy(focus.target).sub(head).normalize(), focus.weight * 0.9);
      camera.lookAt(tmpDir.add(head));
      return;
    }
    const near = closeUp();
    const distance = orbitDistance() * fovDistanceScale();
    if (state.mode === VIEW.SECOND) {
      // カメラ位置はアバターの向きではなく視点操作（yaw）で決める（歩くたびにカメラが回り込まないように）
      const horizontal = distance * Math.cos(state.pitch);
      tmpCam.set(
        head.x + Math.sin(state.yaw) * horizontal,
        THREE.MathUtils.clamp(head.y + distance * Math.sin(state.pitch), 0.1, (typeof ceiling === 'function' ? ceiling(actor.position) : ceiling) - 0.2),
        head.z + Math.cos(state.yaw) * horizontal
      );
      clamp(tmpCam);
      camera.position.copy(tmpCam);
      camera.lookAt(head.x, baseY + height * THREE.MathUtils.lerp(0.62, 0.9, near), head.z);
      return;
    }
    // 3人称：背後から追従（全身と部屋が見やすい高さに注視）
    const targetY = baseY + height * THREE.MathUtils.lerp(0.68, 0.9, near);
    const horizontal = distance * Math.cos(state.pitch);
    tmpCam.set(
      head.x - Math.sin(state.yaw) * horizontal,
      targetY + 0.25 * (1 - near) + distance * Math.sin(state.pitch),
      head.z - Math.cos(state.yaw) * horizontal
    );
    clamp(tmpCam);
    camera.position.copy(tmpCam);
    camera.lookAt(head.x, targetY, head.z);
  }

  updateFov();
  return {
    camera,
    state,
    setMode,
    cycle: () => setMode((state.mode % 3) + 1),
    setPitch,
    setYaw: (value) => (state.yaw = value),
    zoom,
    updateFov,
    setBodyFrame,
    setBodyTarget: (provider) => {
      bodyTarget = provider;
      const target = provider?.();
      if (target) state.yaw = target.heading;
    },
    isBodyFraming: () => frame !== null && state.mode === VIEW.SECOND,
    // 自分以外のアバターを写しているか
    isFramingOther: () => frame !== null && bodyTarget !== null && state.mode === VIEW.SECOND,
    focusBody,
    panBody,
    zoomBody,
    firstPersonFov: () => vfov[VIEW.FIRST],
    setFirstPersonFov,
    lookDirection,
    update
  };
}
