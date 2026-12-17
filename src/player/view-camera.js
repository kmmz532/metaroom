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
const THIRD_PERSON_PITCH_LIMIT = Math.PI / 2 - 0.02;
// ズーム: 顔に近づきすぎる手前でカメラを止め、それ以降は投影を拡大する
const DISTANCE_MIN = 0.35;
const DISTANCE_MAX = 4.2;

export function createViewCamera({ camera, actor, ceiling = Infinity, firstPersonFovKey = 'first-person-fov' }) {
  const vfov = { [VIEW.FIRST]: 60, [VIEW.SECOND]: 35, [VIEW.THIRD]: 45 };
  vfov[VIEW.FIRST] = loadPref(firstPersonFovKey, 60, (v) => v >= 50 && v <= 90);
  const state = { mode: VIEW.THIRD, yaw: Math.PI, pitch: 0.08, distance: 2.45 };
  let viewVfov = vfov[VIEW.THIRD];
  let zoomFovScale = 1; // 1人称のズーム倍率（視野角を狭めて拡大）

  const requestedDistance = () => (state.mode === VIEW.SECOND ? Math.min(state.distance, 1.8) : state.distance);
  // 視野角を狭めた分、同じ大きさに写るようカメラを離す倍率
  const fovDistanceScale = () =>
    Math.tan(THREE.MathUtils.degToRad(REFERENCE_VFOV / 2)) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const orbitDistance = () => Math.max(requestedDistance(), PORTRAIT_MIN_DISTANCE / fovDistanceScale());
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
    const third = state.mode === VIEW.THIRD;
    state.pitch = THREE.MathUtils.clamp(
      value,
      third ? -THIRD_PERSON_PITCH_LIMIT : FIRST_PERSON_PITCH_MIN,
      third ? THIRD_PERSON_PITCH_LIMIT : FIRST_PERSON_PITCH_MAX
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
  // 2人称で、画面の端を覆う画面（右 right px、下 bottom px）を避けて全身を写す。null で元に戻す
  let cover = null;
  function setBodyFrame(next) {
    cover = next;
    if (cover) return;
    camera.clearViewOffset();
    updateFov();
  }
  // 腕を上や横へ伸ばしても収まるよう、身長より広い範囲を写す。壁際でカメラを離せないときは視野角を広げる
  function fitBody(x, baseY, z, height) {
    const { right = 0, bottom = 0 } = cover;
    const { innerWidth: w, innerHeight: h } = window;
    const centerY = baseY + height * 0.56;
    const reach = (height * 0.68) / Math.max(0.3, camera.position.distanceTo(tmpFocus.set(x, centerY, z)));
    const scale = Math.max(h / Math.max(1, h - bottom), h / Math.max(1, w - right));
    camera.fov = Math.min(110, THREE.MathUtils.radToDeg(2 * Math.atan(reach * scale)));
    camera.zoom = 1;
    camera.aspect = w / h;
    camera.setViewOffset(w, h, right / 2, bottom / 2, w, h);
    camera.lookAt(x, centerY, z);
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
  function update({ head, baseY, height, focus = null, clamp = () => {} }) {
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
      tmpCam.set(
        head.x + Math.sin(state.yaw) * distance,
        THREE.MathUtils.clamp(head.y + 0.12, 0.35, ceiling - 0.2),
        head.z + Math.cos(state.yaw) * distance
      );
      clamp(tmpCam);
      camera.position.copy(tmpCam);
      if (cover) fitBody(head.x, baseY, head.z, height);
      else camera.lookAt(head.x, baseY + height * THREE.MathUtils.lerp(0.62, 0.9, near), head.z);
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
    state,
    setMode,
    cycle: () => setMode((state.mode % 3) + 1),
    setPitch,
    setYaw: (value) => (state.yaw = value),
    zoom,
    updateFov,
    setBodyFrame,
    firstPersonFov: () => vfov[VIEW.FIRST],
    setFirstPersonFov,
    lookDirection,
    update
  };
}
