// 3D の面（モニター・看板など）の正面へカメラを寄せ、その面に HTML を重ねて操作できるようにする。
// hooks は view:override などのフック、modal は開いている画面の管理（createMetaroom のもの）
import * as THREE from 'three';
import { reducedMotion } from '../reduced-motion.js';

const ENTER = 0.65;
const LEAVE = 0.4;
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

function layer(className, style) {
  const el = document.createElement('div');
  el.className = className;
  el.style.cssText = style;
  el.style.display = 'none';
  return el;
}

// id: modal の id。className: 重ねる枠と閉じるボタンの欄に付けるクラス。closeLabel: 閉じるボタンの文言
export function createSurfaceView({ camera, modal, hooks, id, label, closeLabel, className = '', now = () => performance.now() / 1000 }) {
  // zoom: 1 は、UI の大きさの設定に左右されず 3D の面と位置を合わせるため
  const frame = layer(
    `surface-view-frame ${className}`,
    'position:fixed;z-index:35;overflow:hidden;box-sizing:border-box;outline:none;touch-action:pan-y;transition:opacity .16s;container-type:size;zoom:1 !important'
  );
  frame.setAttribute('role', 'dialog');
  frame.setAttribute('aria-modal', 'true');
  frame.setAttribute('aria-label', label);
  frame.tabIndex = -1;
  const bar = layer(
    `surface-view-bar ${className}`,
    'position:fixed;z-index:36;bottom:max(16px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%)'
  );
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'btn';
  closeButton.style.minHeight = '44px';
  closeButton.textContent = closeLabel;
  bar.append(closeButton);
  document.body.append(frame, bar);

  let surface = null; // { object, center: [x, y, z], size: [幅, 高さ] }。object のローカル座標で +Z を向く面
  let started = 0;
  let leaving = false;
  let settled = false;
  const from = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const goal = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const target = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const corner = new THREE.Vector3();
  const look = new THREE.Matrix4();
  const active = () => surface !== null;

  function show(on) {
    settled = on;
    frame.style.opacity = on ? '1' : '0';
    frame.style.pointerEvents = on ? 'auto' : 'none';
  }
  function finish() {
    if (!surface) return;
    surface = null;
    leaving = false;
    show(false);
    frame.style.display = bar.style.display = 'none';
    frame.replaceChildren();
    document.body.classList.remove('surface-view-open');
    modal.close(id);
  }
  // instant: 部屋を移るときなど、元の視点へ戻す動きを省く
  function close({ instant = false } = {}) {
    if (!surface) return;
    if (instant || reducedMotion.matches) {
      finish();
      return;
    }
    if (leaving) return;
    // 寄る途中で閉じたときは、いまの視点から戻す
    goal.position.copy(camera.position);
    goal.quaternion.copy(camera.quaternion);
    leaving = true;
    started = now();
    show(false);
    bar.style.display = 'none';
  }
  // 開いている間に呼ぶと、視点はそのままで中身だけを差し替える
  function open(next, body) {
    if (!next || leaving || (!active() && modal.isOpen())) return false;
    const fresh = !active();
    surface = next;
    frame.replaceChildren(body);
    if (fresh) {
      from.position.copy(camera.position);
      from.quaternion.copy(camera.quaternion);
      started = now();
      show(false);
      frame.style.display = bar.style.display = 'block';
      if (document.pointerLockElement) document.exitPointerLock();
      modal.open(id);
      document.body.classList.add('surface-view-open');
    }
    frame.focus({ preventScroll: true });
    return true;
  }

  function aim() {
    const { object, center, size } = surface;
    object.updateWorldMatrix(true, false);
    object.localToWorld(target.fromArray(center));
    normal.set(0, 0, 1).transformDirection(object.matrixWorld);
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2));
    // 高さは閉じるボタンに重ならない範囲で最大8割、幅は約9割まで
    const free = THREE.MathUtils.clamp(1 - (2 * (bar.offsetHeight + 28)) / innerHeight, 0.4, 0.8);
    const distance = Math.max(size[1] / (2 * tan * free), size[0] / (2 * tan * camera.aspect * 0.92));
    goal.position.copy(target).addScaledVector(normal, distance);
    goal.quaternion.setFromRotationMatrix(look.lookAt(goal.position, target, camera.up));
  }
  function placeCamera() {
    if (!surface) return;
    const length = leaving ? LEAVE : reducedMotion.matches ? 0 : ENTER;
    const t = length ? Math.min(1, (now() - started) / length) : 1;
    if (!leaving) aim();
    const k = leaving ? 1 - ease(t) : ease(t);
    camera.position.lerpVectors(from.position, goal.position, k);
    camera.quaternion.slerpQuaternions(from.quaternion, goal.quaternion, k);
    camera.updateMatrixWorld(true);
    if (t < 1) return;
    // 寄る途中は 3D の面と形がずれるため、寄り切ってから重ねる
    if (leaving) finish();
    else if (!settled) show(true);
  }
  function placeFrame() {
    if (!surface || leaving) return;
    const { object, center, size } = surface;
    const xs = [];
    const ys = [];
    for (const x of [-0.5, 0.5]) {
      for (const y of [-0.5, 0.5]) {
        corner.set(center[0] + x * size[0], center[1] + y * size[1], center[2]);
        object.localToWorld(corner).project(camera);
        xs.push(((corner.x + 1) * innerWidth) / 2);
        ys.push(((1 - corner.y) * innerHeight) / 2);
      }
    }
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    frame.style.left = `${left}px`;
    frame.style.top = `${top}px`;
    frame.style.width = `${Math.max(...xs) - left}px`;
    frame.style.height = `${Math.max(...ys) - top}px`;
  }

  closeButton.addEventListener('click', () => close());
  for (const el of [frame, bar]) {
    for (const event of ['pointerdown', 'pointerup', 'touchstart', 'wheel', 'contextmenu']) {
      el.addEventListener(event, (e) => e.stopPropagation());
    }
    // Tab は、重ねた面と閉じるボタンの中だけを移る
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      e.preventDefault();
      const items = [...frame.querySelectorAll('button:not(:disabled):not([tabindex="-1"]), [role="tabpanel"][tabindex="0"]'), closeButton];
      const i = items.indexOf(document.activeElement);
      const next = i < 0 ? (e.shiftKey ? items.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + items.length) % items.length;
      items[next].focus();
    });
  }
  hooks.filter('view:override', (done) => {
    if (!active()) return done;
    placeCamera();
    return true;
  });
  for (const name of ['view:avatar', 'view:arms', 'look:enabled', 'input:interact-click', 'dialog:open']) hooks.guard(name, () => !active());
  hooks.guard('input:keydown', (e) => {
    if (!active() || e.key !== 'Escape') return true;
    e.preventDefault();
    close();
    return false;
  });
  hooks.on('player:render', placeFrame);
  return {
    active,
    open,
    close,
    dispose() {
      finish();
      frame.remove();
      bar.remove();
    }
  };
}
