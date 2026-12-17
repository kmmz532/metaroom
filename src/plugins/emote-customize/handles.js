// アバターの関節に重ねて表示する点。ドラッグすると関節を曲げる。
// 点は DOM の要素とし、毎フレーム、描画に使うカメラから見た位置に置く
import * as THREE from 'three';
import { readJoint } from '../../avatar/joint-pose.js';
import { aimBoneWorld, reachHand } from '../../avatar/pose.js';
import { createElement as el } from '../../util.js';

const HEAD_TURN = 0.01; // 頭の点を 1 px 動かしたときの回転（ラジアン）
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

const bonePosition = (bone) => (target) => bone.getWorldPosition(target);

// すねのボーンの子のうち、いちばん離れたもの（足首）
function ankleOf(lower) {
  const from = lower.getWorldPosition(new THREE.Vector3());
  const to = new THREE.Vector3();
  let best = null;
  let distance = 1e-8;
  for (const child of lower.children) {
    if (child.isMesh) continue;
    const d = child.getWorldPosition(to).distanceToSquared(from);
    if (d > distance) [best, distance] = [child, d];
  }
  return best;
}

// 点の一覧 [{ joint: 選ぶ関節, changes: 曲がる関節, position(target), move(target) }]
function listHandles({ rig, root, height }) {
  const list = [];
  const from = new THREE.Vector3();
  const aim = (bone, child) => (target) => aimBoneWorld(bone, child, target.sub(bone.getWorldPosition(from)), 1);
  if (rig.head)
    list.push({
      joint: 'head',
      position: (target) => rig.head.bone.getWorldPosition(target).addScaledVector(Y, height * 0.07),
      turn: true
    });
  const top = rig.neck?.bone ?? rig.head?.bone;
  if (rig.spine && top)
    list.push({ joint: 'spine', changes: ['spine'], position: bonePosition(top), move: aim(rig.spine.bone, top) });
  for (const side of ['left', 'right'])
    for (const limb of ['Arm', 'Leg']) {
      const names = [`${side}Upper${limb}`, `${side}Lower${limb}`];
      const [upper, lower] = names.map((name) => rig[name]?.bone);
      if (!upper || !lower) continue;
      list.push({ joint: names[0], changes: [names[0]], position: bonePosition(lower), move: aim(upper, lower) });
      const end = limb === 'Arm' ? rig[`${side}Hand`] : ankleOf(lower);
      if (!end) continue;
      // ひざは前へ、ひじは下と少し外側・後ろへ突き出すように曲げる
      const out = side === 'left' ? 0.4 : -0.4;
      const direction = limb === 'Leg' ? [0, 0, 1] : [out, -1, -0.3];
      const bend = () => new THREE.Vector3(...direction).transformDirection(root.matrixWorld);
      list.push({
        joint: names[1],
        changes: names,
        position: bonePosition(end),
        move: (target) => reachHand(upper, lower, end, target, 1, bend())
      });
    }
  return list;
}

// getContext(): { rig, root, height } / canvas: 描画先の要素 / panel: 点を隠す範囲の要素
// getRotation(関節): 今の回転 / onSelect(関節) / onChange({ 関節: 回転（Quaternion） })
export function createHandles({ getContext, canvas, panel, getRotation, onSelect, onChange }) {
  const element = el('div', 'emote-handles');
  element.setAttribute('aria-hidden', 'true');
  let current = null;
  let handles = [];
  let drag = null;
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const pointer = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane();

  function build(context) {
    current = context.rig;
    drag = null;
    handles = listHandles(context).map((handle) => {
      const dot = el('button', 'emote-handle', { type: 'button', tabIndex: -1 });
      dot.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        dot.setPointerCapture(e.pointerId);
        const r = dot.getBoundingClientRect();
        const offset = [r.left + r.width / 2 - e.clientX, r.top + r.height / 2 - e.clientY];
        drag = { handle, x: e.clientX, y: e.clientY, offset, dx: 0, dy: 0, moved: false };
        onSelect(handle.joint);
      });
      dot.addEventListener('pointermove', (e) => {
        if (drag?.handle !== handle) return;
        drag.dx += e.clientX - drag.x;
        drag.dy += e.clientY - drag.y;
        drag.x = e.clientX;
        drag.y = e.clientY;
        drag.moved = true;
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
        dot.addEventListener(type, () => {
          if (drag?.handle === handle) drag = null;
        });
      return { ...handle, dot };
    });
    element.replaceChildren(...handles.map(({ dot }) => dot));
  }

  function applyDrag({ rig, root }, camera, rect) {
    if (!drag.moved) return;
    drag.moved = false;
    const { handle } = drag;
    if (handle.turn) {
      // カメラが正面にあるときも背後にあるときも、動かした方へ顔を向ける
      const left = point.set(1, 0, 0).transformDirection(root.matrixWorld);
      const sign = normal.set(1, 0, 0).applyQuaternion(camera.quaternion).dot(left) < 0 ? -1 : 1;
      const turn = new THREE.Quaternion().setFromAxisAngle(Y, drag.dx * HEAD_TURN * sign);
      const nod = new THREE.Quaternion().setFromAxisAngle(X, drag.dy * HEAD_TURN);
      drag.dx = 0;
      drag.dy = 0;
      onChange({ head: turn.multiply(getRotation('head')).multiply(nod) });
      return;
    }
    // 関節を通り、カメラに正対する面の上で動かす
    pointer.set(
      ((drag.x + drag.offset[0] - rect.left) / rect.width) * 2 - 1,
      1 - ((drag.y + drag.offset[1] - rect.top) / rect.height) * 2
    );
    ray.setFromCamera(pointer, camera);
    plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(normal), handle.position(point));
    const target = ray.ray.intersectPlane(plane, new THREE.Vector3());
    if (!target) return;
    handle.move(target);
    onChange(Object.fromEntries(handle.changes.map((name) => [name, readJoint(rig, root, name)])));
  }

  return {
    element,
    // 姿勢とカメラが決まった後に、毎フレーム呼ぶ。editable が false の間は点を隠す
    update(camera, { selected, editable }) {
      const context = getContext();
      element.hidden = !editable || !context.rig;
      if (element.hidden) {
        drag = null;
        return;
      }
      if (context.rig !== current) build(context);
      const rect = canvas.getBoundingClientRect();
      const cover = panel.getBoundingClientRect();
      if (drag) applyDrag(context, camera, rect);
      for (const { joint, position, dot } of handles) {
        position(point).project(camera);
        const x = rect.left + ((point.x + 1) / 2) * rect.width;
        const y = rect.top + ((1 - point.y) / 2) * rect.height;
        const covered = x > cover.left && x < cover.right && y > cover.top && y < cover.bottom;
        dot.style.visibility = point.z > 1 || covered ? 'hidden' : '';
        dot.style.left = `${x}px`;
        dot.style.top = `${y}px`;
        dot.classList.toggle('selected', joint === selected);
      }
    }
  };
}
