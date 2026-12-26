// 写真モード。画面の部品を隠し、カメラを動かして撮影し、PNG で保存する。
//
//   createPhotoMode({ t, showToast, canvas, render, actor, yaw, mirrored, bounds, filePrefix, keyHint, onChange, canStart })
//     render(): 撮影する1枚を描画する（描画直後に読み出すため preserveDrawingBuffer は不要）
//     yaw(): カメラの水平の向き / mirrored(): 前後左右を反転するか（2人称）
//     bounds(): カメラを動かせる範囲 { minX, maxX, minZ, maxZ }（世界座標）
//     keyHint(binding, label): ボタンに添えるキーの表示（HTML）。キーボードがない環境では空にする
//     canTake(): 今撮影できるか。false の間は保存しない（描画できない画面を空の画像として保存しないため）
//     onChange(state): 写真モードの開始・終了と、移動の対象（カメラ・本人）を切り替えたとき
//   戻り値の state は { active, lift, shift, movesAvatar }。lift は上下、shift は水平に動かしたカメラの量（m）
import * as THREE from 'three';
import { createElement as el } from '../util.js';

export const PHOTO_LIFT_SPEED = 0.9;

export function createPhotoMode({
  t = (key) => key,
  showToast = () => {},
  canvas,
  render,
  actor,
  yaw = () => 0,
  mirrored = () => false,
  bounds = () => null,
  filePrefix = 'metaroom',
  keyHint = () => '',
  onChange = () => {},
  canStart = () => true,
  canTake = () => true,
  parent = document.body
}) {
  const state = { active: false, lift: 0, shift: new THREE.Vector3(), movesAvatar: false };
  let disposed = false;
  const bar = el('div', 'center-x', { id: 'photo-bar' });
  const shutter = el('button', 'is-primary', { type: 'button', textContent: t('metaroom.photo.shutter') });
  const exit = el('button', '', { type: 'button' });
  exit.append(t('metaroom.photo.exit'));
  exit.insertAdjacentHTML('beforeend', keyHint('photo', 'P'));
  // 移動キーで動かす対象（カメラ／本人）の切り替え
  const moveTarget = el('button', '', { type: 'button' });
  const down = el('button', 'touch-controls', { type: 'button', textContent: t('metaroom.photo.down') });
  const up = el('button', 'touch-controls', { type: 'button', textContent: t('metaroom.photo.up') });
  function renderMoveTarget() {
    moveTarget.textContent = t(state.movesAvatar ? 'metaroom.photo.moveAvatar' : 'metaroom.photo.moveCamera');
    if (!state.movesAvatar) moveTarget.insertAdjacentHTML('beforeend', keyHint('photoAvatar', 'Alt'));
  }
  function toggleMoveTarget() {
    if (!state.active) return;
    state.movesAvatar = !state.movesAvatar;
    renderMoveTarget();
    onChange(state);
  }
  renderMoveTarget();
  moveTarget.addEventListener('click', toggleMoveTarget);
  down.addEventListener('click', () => (state.lift -= 0.2));
  up.addEventListener('click', () => (state.lift += 0.2));
  bar.append(shutter, moveTarget, down, up, exit);
  parent.appendChild(bar);
  for (const type of ['pointerdown', 'touchstart']) bar.addEventListener(type, (e) => e.stopPropagation());

  function toggle() {
    if (disposed || (!state.active && !canStart())) return false;
    state.active = !state.active;
    state.lift = 0;
    state.shift.set(0, 0, 0);
    state.movesAvatar = false;
    renderMoveTarget();
    document.body.classList.toggle('photo-mode', state.active);
    bar.style.display = state.active ? 'flex' : 'none';
    onChange(state);
    return state.active;
  }
  // 移動キーの入力（前後・左右）で、アバターを置いたままカメラを水平に動かす
  function move(forward, right, dt) {
    if (!forward && !right) return;
    const sign = mirrored() ? -1 : 1;
    const f = Math.sin(yaw()) * sign;
    const g = Math.cos(yaw()) * sign;
    state.shift.x += (f * forward - g * right) * 1.2 * dt;
    state.shift.z += (g * forward + f * right) * 1.2 * dt;
    // 撮影位置の基準点を、範囲の内側にとどめる
    const area = bounds();
    if (!area) return;
    const margin = 0.15;
    const p = actor.position;
    state.shift.x = THREE.MathUtils.clamp(state.shift.x, area.minX + margin - p.x, area.maxX - margin - p.x);
    state.shift.z = THREE.MathUtils.clamp(state.shift.z, area.minZ + margin - p.z, area.maxZ - margin - p.z);
  }
  // 上下に動かす。dir は -1〜1。min・max は足元からの高さの範囲
  function lift(dir, dt, min = -Infinity, max = Infinity) {
    state.lift = THREE.MathUtils.clamp(state.lift + dir * PHOTO_LIFT_SPEED * dt, min, max);
  }
  function take() {
    if (disposed || !canTake()) return;
    render();
    canvas.toBlob((blob) => {
      if (!blob || disposed) return;
      const d = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${filePrefix}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      showToast(t('metaroom.photo.saved'));
    }, 'image/png');
  }
  shutter.addEventListener('click', take);
  exit.addEventListener('click', toggle);
  function dispose() {
    if (disposed) return false;
    disposed = true;
    const wasActive = state.active;
    state.active = false;
    state.lift = 0;
    state.shift.set(0, 0, 0);
    state.movesAvatar = false;
    document.body.classList.remove('photo-mode');
    bar.remove();
    if (wasActive) onChange(state);
    return true;
  }

  return { state, toggle, toggleMoveTarget, move, lift, take, dispose };
}
