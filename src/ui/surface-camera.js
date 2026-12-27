// 3D の面（モニター・看板など）の正面へカメラを寄せ、閉じると元の視点へ戻す。
// 面に重ねる要素は利用する側が用意する（HTML を重ねるだけなら surface-view.js を使う）
import * as THREE from 'three';
import { reducedMotion } from '../reduced-motion.js';

const ENTER = 0.65;
const LEAVE = 0.4;
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

//   hooks: view:override などのフック
//   barHeight(): 画面の下に置く操作欄の高さ（px）。面と重ならない距離にする
//   onSettle(on): 寄り切って面と要素の位置が合ったとき true、離れ始めたとき false
//   onClosed(): 元の視点へ戻り終えたとき
export function createSurfaceCamera({ camera, hooks, barHeight = () => 0, onSettle = () => {}, onClosed = () => {}, now = () => performance.now() / 1000 }) {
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
  // カメラを置けない間（VR など）は、寄らずに要素だけを画面の中央に出す
  const fixed = () => !hooks.check('camera:update');

  function settle(on) {
    if (settled === on) return;
    settled = on;
    onSettle(on);
  }
  function finish() {
    if (!surface) return;
    surface = null;
    leaving = false;
    settle(false);
    onClosed();
  }
  // 開いている間に呼ぶと、寄る先だけを変える。戻る途中は開けない
  function open(next) {
    if (!next || leaving) return false;
    if (!surface) {
      from.position.copy(camera.position);
      from.quaternion.copy(camera.quaternion);
      started = now();
    }
    surface = next;
    return true;
  }
  // instant: 部屋を移るときなど、元の視点へ戻す動きを省く
  function close({ instant = false } = {}) {
    if (!surface) return;
    if (instant || reducedMotion.matches || fixed()) {
      finish();
      return;
    }
    if (leaving) return;
    // 寄る途中で閉じたときは、いまの視点から戻す
    goal.position.copy(camera.position);
    goal.quaternion.copy(camera.quaternion);
    leaving = true;
    started = now();
    settle(false);
  }

  function aim() {
    const { object, center, size } = surface;
    object.updateWorldMatrix(true, false);
    object.localToWorld(target.fromArray(center));
    normal.set(0, 0, 1).transformDirection(object.matrixWorld);
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2));
    // 高さは操作欄に重ならない範囲で最大8割、幅は約9割まで
    const free = THREE.MathUtils.clamp(1 - (2 * (barHeight() + 28)) / innerHeight, 0.4, 0.8);
    const distance = Math.max(size[1] / (2 * tan * free), size[0] / (2 * tan * camera.aspect * 0.92));
    goal.position.copy(target).addScaledVector(normal, distance);
    goal.quaternion.setFromRotationMatrix(look.lookAt(goal.position, target, camera.up));
  }
  function placeCamera() {
    const length = leaving ? LEAVE : reducedMotion.matches ? 0 : ENTER;
    const t = length ? Math.min(1, (now() - started) / length) : 1;
    if (!leaving) aim();
    const k = leaving ? 1 - ease(t) : ease(t);
    camera.position.lerpVectors(from.position, goal.position, k);
    camera.quaternion.slerpQuaternions(from.quaternion, goal.quaternion, k);
    camera.updateMatrixWorld(true);
    if (t < 1) return;
    if (leaving) finish();
    else settle(true);
  }
  // 面が画面に占める長方形（px）。開いていないときと戻る途中は null
  function rect() {
    if (!surface || leaving) return null;
    const { object, center, size } = surface;
    if (fixed()) {
      settle(true);
      const scale = Math.min((innerWidth * 0.9) / size[0], (innerHeight - 2 * (barHeight() + 28)) / size[1]);
      const [width, height] = [size[0] * scale, size[1] * scale];
      return { left: (innerWidth - width) / 2, top: (innerHeight - height) / 2, width, height };
    }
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
    return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
  }

  // 寄っている間と戻る途中は、アバターと腕を隠し、視点と近くの物を操作しない
  hooks.filter('view:override', (done) => {
    // ほかのプラグインが先にカメラを置いていても、面へ寄る方を優先する
    if (!active()) return done;
    placeCamera();
    return true;
  });
  for (const name of ['view:avatar', 'view:arms', 'look:enabled', 'input:interact-click']) hooks.guard(name, () => !active());
  return { active, open, close, rect };
}
