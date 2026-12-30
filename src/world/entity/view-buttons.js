// 見た目の部品を直接押す操作。ObjectView の button() で結び付けた部品を、クリック・タップ・VR の光線で狙って実行する。
// 狙いの位置は、フック input:hover と input:primary-start（src/player/pointer-hover.js）で受け取る。
// 狙っている間のホイールは、フック input:wheel で受け取り、部品の wheel の操作を実行する。
import * as THREE from 'three';
import { aimRay, pointerAt } from '../../input/pointer-aim.js';
import { createMeshRay } from '../../mesh-ray.js';

const BODY_HEIGHT = 1.6; // 届く距離を測るときの体の高さ（m）
const WHEEL_STEP = 60; // ホイールの量がこれだけたまるごとに1つ進める。多くのマウスは1目盛りが100
const WHEEL_WAIT = 90; // 続けて進めるときの間隔（ミリ秒）。タッチパッドの慣性で進みすぎないようにする
const NOTICE_RANGE = 3; // 届く距離の何倍までなら、離れすぎていることを知らせるか
const HIGHLIGHT = new THREE.MeshBasicMaterial({
  color: 0xffffff, transparent: true, opacity: 0.28, depthWrite: false, fog: false,
  polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
});

const isShown = (node) => {
  for (let at = node; at; at = at.parent) if (at.visible === false) return false;
  return true;
};

// 体（足元の位置）から点までの距離
export function bodyDistance(body, point) {
  const y = THREE.MathUtils.clamp(point.y, body.y, body.y + BODY_HEIGHT);
  return Math.hypot(point.x - body.x, point.y - y, point.z - body.z);
}

// views(): 狙える見た目 [view] を返す / reachOf(view, button): 使えるなら届く距離、使えなければ null
// clear(view, point): 途中に遮る物がないか / press(view, button, point) / tooFar() / invalidate() / now(): 時刻（ミリ秒）
export function createViewButtons({ hooks, camera, views, reachOf, clear = () => true, press, tooFar = () => {}, invalidate = () => {}, now = () => performance.now() }) {
  const ray = createMeshRay();
  let hovered = null; // { view, button, point, marks }

  // 描画の前に調べるため、行列には前のフレームの位置が残っている。乗り物の中の物も今の位置で調べる
  const before = new THREE.Matrix4();
  function place(view) {
    before.copy(view.matrixWorld);
    view.updateWorldMatrix(true, false);
    if (!before.equals(view.matrixWorld)) view.updateWorldMatrix(false, true);
  }

  // 狙っている部品。{ view, button, point, near } か null。部品の手前に、同じ見た目のほかの部分があれば押せない
  function aim(at, body) {
    const eye = camera();
    if (!at || !eye || !body) return null;
    let best = null;
    aimRay(ray, at, eye);
    for (const view of views()) {
      if (!view.buttons.size || !isShown(view)) continue;
      place(view);
      const hit = ray.intersectObject(view, true).find(({ object }) => object.isMesh && isShown(object) &&
        (object.material?.visible !== false || view.buttonOf(object)));
      if (!hit || (best && best.distance <= hit.distance)) continue;
      const button = view.buttonOf(hit.object);
      const reach = button ? reachOf(view, button) : null;
      const far = reach === null ? Infinity : bodyDistance(body, hit.point) / reach;
      best = { view, button: far <= NOTICE_RANGE ? button : null, point: hit.point, near: far <= 1, distance: hit.distance };
    }
    return best?.button && clear(best.view, best.point) ? best : null;
  }

  function hover(next) {
    if (next?.button === hovered?.button && next?.view === hovered?.view) {
      if (hovered) hovered.point = next.point;
      return;
    }
    for (const mark of hovered?.marks ?? []) mark.removeFromParent();
    hovered = next && { view: next.view, button: next.button, point: next.point, marks: [] };
    const meshes = [];
    next?.button.part.traverse((mesh) => { if (mesh.isMesh && !mesh.isSkinnedMesh && !mesh.isInstancedMesh) meshes.push(mesh); });
    for (const mesh of meshes) {
      const mark = new THREE.Mesh(mesh.geometry, HIGHLIGHT);
      mark.raycast = () => {};
      mark.renderOrder = mesh.renderOrder + 1;
      mesh.add(mark);
      hovered.marks.push(mark);
    }
    invalidate();
  }

  const offHover = hooks.filter('input:hover', (state, at, body) => {
    const found = state && state !== 'aim' ? null : aim(at, body);
    hover(found?.near ? found : null);
    if (!found) return state;
    at.distance = found.distance;
    return found.near ? 'press' : 'aim';
  });
  const offPress = hooks.filter('input:primary-start', (handled, event, body) => {
    const found = handled ? null : aim(pointerAt(event), body);
    if (!found) return handled;
    if (found.near) press(found.view, found.button, found.point.clone());
    else tooFar();
    return true;
  });
  let turned = 0, turnedAt = -Infinity, turnedPart = null; // たまったホイールの量と、最後に進めた時刻、回している部品
  const offWheel = hooks.filter('input:wheel', (handled, amount) => {
    const { view, button, point } = hovered ?? {};
    if (handled || !button?.wheel) return handled;
    if (turnedPart !== button.part || Math.sign(amount) !== Math.sign(turned)) turned = 0;
    turnedPart = button.part;
    turned += amount;
    if (Math.abs(turned) >= WHEEL_STEP && now() - turnedAt >= WHEEL_WAIT) {
      press(view, button.wheel === true ? button : { ...button, action: button.wheel, value: Math.sign(turned) }, point.clone());
      turned = 0;
      turnedAt = now();
    }
    return true;
  });
  return {
    get hovered() { return hovered; },
    // 取り除く見た目を狙っていれば、強調をやめる
    forget(view) { if (hovered?.view === view) hover(null); },
    dispose() { hover(null); offHover(); offPress(); offWheel(); }
  };
}
