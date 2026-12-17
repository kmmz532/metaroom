// アバターの関節に重ねて表示する点。ドラッグすると関節を曲げる。
// 点は DOM の要素とし、毎フレーム、描画に使うカメラから見た位置に置く
import * as THREE from 'three';
import { childJoint, MIN_HIP_HEIGHT, readJoint } from '../../avatar/joint-pose.js';
import { createElement as el } from '../../util.js';
import {
  aimUpper,
  anglesOf,
  FINGERS,
  fromQuaternion,
  levelFoot,
  limitRotation,
  placeFoot,
  solveLimb,
  toQuaternion
} from './joints.js';

const DEG = Math.PI / 180;
const HEAD_TURN = 0.01; // 頭の点を 1 px 動かしたときの回転（ラジアン）
const FINGER_GAP = 14; // 隣の点とこの距離（px）より近い指の点は隠す。拡大すると表示する
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

const positionOf = (bone) => bone.getWorldPosition(new THREE.Vector3());

// 点の一覧と、腰を動かす関数。点は { joint: 選ぶ関節, position(), move(target, { camera, dx, dy, rect }, free): { 関節: 値 } }
// getValue(関節): 編集中の値
function listHandles({ rig, root, height, hipY }, getValue) {
  const list = [];
  const legs = [];
  const read = (name) => readJoint(rig, root, name);
  const toBody = (v) => v.transformDirection(root.matrixWorld.clone().invert());
  const direction = (from, to) => toBody(to.clone().sub(from));
  const limit = (name, rotation, free) => fromQuaternion(free ? rotation : limitRotation(name, rotation));

  if (rig.head)
    list.push({
      joint: 'head',
      position: () => positionOf(rig.head.bone).addScaledVector(Y, height * 0.07),
      move(_target, { camera, dx, dy }, free) {
        // カメラが正面にあるときも背後にあるときも、動かした方へ顔を向ける
        const left = X.clone().transformDirection(root.matrixWorld);
        const sign = X.clone().applyQuaternion(camera.quaternion).dot(left) < 0 ? -1 : 1;
        const turn = new THREE.Quaternion().setFromAxisAngle(Y, dx * HEAD_TURN * sign);
        const nod = new THREE.Quaternion().setFromAxisAngle(X, dy * HEAD_TURN);
        return { head: limit('head', turn.multiply(toQuaternion(getValue('head'))).multiply(nod), free) };
      }
    });
  const top = rig.neck?.bone ?? rig.head?.bone;
  if (rig.spine && top)
    list.push({
      joint: 'spine',
      position: () => positionOf(top),
      move(target, _drag, free) {
        const base = positionOf(rig.spine.bone);
        const delta = new THREE.Quaternion().setFromUnitVectors(
          direction(base, positionOf(top)),
          direction(base, target)
        );
        return { spine: limit('spine', delta.multiply(read('spine')), free) };
      }
    });

  for (const side of ['left', 'right'])
    for (const limb of ['Arm', 'Leg']) {
      const [upperName, lowerName] = [`${side}Upper${limb}`, `${side}Lower${limb}`];
      const [upper, lower] = [rig[upperName]?.bone, rig[lowerName]?.bone];
      if (!upper || !lower) continue;
      const end = limb === 'Arm' ? rig[`${side}Hand`] : childJoint(lower);
      // 今のボーンの向きから、親の関節の座標系と、基準の姿勢での骨の向きを求める
      const measure = () => {
        const points = [upper, lower, ...(end ? [end] : [])].map(positionOf);
        const parent = new THREE.Quaternion();
        if (limb === 'Arm') parent.copy(read('spine')).multiply(read('chest'));
        const inverse = parent.invert();
        const rotations = [read(upperName), read(lowerName)];
        const local = (a, b) => direction(a, b).applyQuaternion(inverse);
        const rest = { upper: local(points[0], points[1]).applyQuaternion(rotations[0].clone().invert()) };
        if (end)
          rest.lower = local(points[1], points[2])
            .applyQuaternion(rotations[0].clone().invert())
            .applyQuaternion(rotations[1].clone().invert());
        return { points, local, rest, twist: anglesOf(upperName, rotations[0])[2] * (side === 'right' ? -1 : 1) };
      };
      list.push({
        joint: upperName,
        position: () => positionOf(lower),
        move(target, _drag, free) {
          const { points, local, rest, twist } = measure();
          return { [upperName]: limit(upperName, aimUpper(rest.upper, local(points[0], target), twist), free) };
        }
      });
      if (!end) continue;
      // ひざは前へ、ひじは下と少し外側・後ろへ突き出すように曲げる
      const hint = limb === 'Leg' ? [0, 0, 1] : [side === 'left' ? 0.4 : -0.4, -1, -0.3];
      const reachFor = (target, free) => {
        const { points, local, rest, twist } = measure();
        // 2つの骨の長さを保ったまま先を target に近づけたときの、ひじ・ひざの位置
        const a = points[0].distanceTo(points[1]);
        const b = points[1].distanceTo(points[2]);
        const line = target.clone().sub(points[0]);
        const reach = THREE.MathUtils.clamp(line.length(), Math.abs(a - b) + 1e-4, a + b - 1e-4);
        line.normalize();
        const bend = new THREE.Vector3(...hint).transformDirection(root.matrixWorld);
        bend.addScaledVector(line, -bend.dot(line));
        if (bend.lengthSq() < 1e-6) bend.copy(X).addScaledVector(line, -X.dot(line));
        const along = (a * a - b * b + reach * reach) / (2 * reach);
        const joint = points[0]
          .clone()
          .addScaledVector(line, along)
          .addScaledVector(bend.normalize(), Math.sqrt(Math.max(0, a * a - along * along)));
        const tip = points[0].clone().addScaledVector(line, reach);
        return solveLimb(upperName, {
          rest,
          upper: local(points[0], joint),
          lower: local(joint, tip),
          twist,
          free
        });
      };
      const values = (result) =>
        Object.fromEntries(Object.entries(result).map(([name, q]) => [name, fromQuaternion(q)]));
      list.push({
        joint: lowerName,
        position: () => positionOf(end),
        move: (target, _drag, free) => values(reachFor(target, free))
      });
      if (limb === 'Leg')
        legs.push({
          upper,
          end,
          length: () => positionOf(upper).distanceTo(positionOf(lower)) + positionOf(lower).distanceTo(positionOf(end)),
          move(target, free) {
            const result = reachFor(target, free);
            const foot = `${side}Foot`;
            return values({ ...result, [foot]: levelFoot(foot, result[upperName], result[lowerName], free) });
          }
        });
    }

  for (const side of ['left', 'right'])
    for (const finger of FINGERS) {
      const bones = (rig[`${side}Fingers`] ?? []).filter((f) => f.finger === finger.toLowerCase());
      const first = bones.find((f) => f.segment === 0);
      const last = bones.reduce((a, b) => (b.segment > (a?.segment ?? -1) ? b : a), null);
      if (!first || !last) continue;
      const name = side + finger;
      // 先の骨には子がないことが多いため、点は最後の関節に置く
      const tip = last.bone;
      list.push({
        joint: name,
        finger: true,
        position: () => positionOf(tip),
        // 画面の上での動きに最も近くなるように、曲げと開きを変える
        move(_target, { camera, dx, dy, rect }) {
          const from = positionOf(first.bone);
          const to = positionOf(tip);
          const screen = (v) => {
            const p = v.project(camera);
            return [(p.x * rect.width) / 2, (-p.y * rect.height) / 2];
          };
          const origin = screen(to.clone());
          // 1度回したときに、点が画面で動く量
          const effect = (axis) => {
            const world = axis.clone().transformDirection(first.bone.parent.matrixWorld);
            const moved = screen(
              to
                .clone()
                .sub(from)
                .applyAxisAngle(world, 5 * DEG)
                .add(from)
            );
            return [(moved[0] - origin[0]) / 5, (moved[1] - origin[1]) / 5];
          };
          const change = ([x, y]) => THREE.MathUtils.clamp((x * dx + y * dy) / (x * x + y * y + 0.01), -20, 20);
          const bend = change(effect(first.axis));
          const [root, end, spread] = getValue(name);
          return { [name]: [root + bend, end + bend, spread + change(effect(first.spread))] };
        }
      });
    }

  // ---- 腰。足を床に残したまま体を動かし、脚を曲げる ----
  // 位置は、立っているときの股関節からの [左, 上, 前]（hipY に対する割合、%）で表す
  const toActor = (v) => root.parent.worldToLocal(v);
  const hipCenter = () => {
    const center = new THREE.Vector3();
    for (const { upper } of legs) center.add(toActor(positionOf(upper)));
    return center.divideScalar(legs.length);
  };
  // 基準の姿勢での、体の原点から見た股関節の中心と足首の位置
  const rest = legs.length === 2 && {
    hip: hipCenter().sub(root.position),
    feet: legs.map(({ upper, end, length }) => {
      const foot = toActor(positionOf(upper)).sub(root.position);
      foot.y = Math.max(0, foot.y - length());
      return end && foot;
    })
  };
  const hips = rest && {
    read() {
      const { x, y, z } = hipCenter().sub(rest.hip);
      return [x, y, z].map((v) => (v / hipY) * 100);
    },
    // 動かす前の足首の位置
    feet: () => legs.map(({ end }) => toActor(positionOf(end))),
    restFeet: () => rest.feet.map((foot) => foot.clone()),
    move([x, y, z], feet, free) {
      const unit = hipY / 100;
      const floor = MIN_HIP_HEIGHT * hipY - rest.hip.y; // お尻が床に着く高さ
      const wanted = y * unit;
      const height = THREE.MathUtils.clamp(wanted, floor, 0);
      const shift = new THREE.Vector3(x * unit, height, z * unit).add(rest.hip).sub(hipCenter());
      // 立っているときより上は宙に浮かせる。床より下へは、制限を外したときだけ埋める
      const lift = wanted > 0 || free ? wanted - height : 0;
      const result = { hips: [x, lift / unit, z] };
      legs.forEach((leg, i) => {
        const foot = feet[i].clone();
        // 上げている足は動かさない
        if (foot.y - root.position.y > rest.feet[i].y + hipY * 0.25 && foot.y > rest.feet[i].y + hipY * 0.25) return;
        foot.y = rest.feet[i].y;
        const hip = toActor(positionOf(leg.upper)).add(shift);
        const target = placeFoot(hip, foot, leg.length()).sub(shift);
        Object.assign(result, leg.move(root.parent.localToWorld(target), free));
      });
      return result;
    }
  };
  if (hips) {
    let feet = null;
    list.push({
      joint: 'hips',
      position: () => root.parent.localToWorld(hipCenter()),
      start() {
        feet = hips.feet();
      },
      move(target, _drag, free) {
        const { x, y, z } = toActor(target.clone()).sub(rest.hip);
        return hips.move(
          [x, y, z].map((v) => (v / hipY) * 100),
          feet,
          free
        );
      }
    });
  }
  return { list, hips };
}

// getContext(): { rig, root, height } / canvas: 描画先の要素 / panel: 点を隠す範囲の要素
// getValue(関節): 編集中の値 / onSelect(関節) / onChange({ 関節: 値 })
export function createHandles({ getContext, canvas, panel, getValue, onSelect, onChange }) {
  const element = el('div', 'emote-handles');
  element.setAttribute('aria-hidden', 'true');
  let current = null;
  let handles = [];
  let hips = null;
  let drag = null;
  const pointer = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane();

  function build(context) {
    current = context.rig;
    drag = null;
    const listed = listHandles(context, getValue);
    hips = listed.hips;
    handles = listed.list.map((handle) => {
      const dot = el(
        'button',
        `emote-handle${handle.finger ? ' finger' : ''}${handle.joint === 'hips' ? ' hips' : ''}`,
        { type: 'button', tabIndex: -1 }
      );
      dot.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        dot.setPointerCapture(e.pointerId);
        const r = dot.getBoundingClientRect();
        const offset = [r.left + r.width / 2 - e.clientX, r.top + r.height / 2 - e.clientY];
        drag = { handle, x: e.clientX, y: e.clientY, offset, dx: 0, dy: 0 };
        handle.start?.();
        onSelect(handle.joint);
      });
      dot.addEventListener('pointermove', (e) => {
        if (drag?.handle !== handle) return;
        drag.dx += e.clientX - drag.x;
        drag.dy += e.clientY - drag.y;
        drag.x = e.clientX;
        drag.y = e.clientY;
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
        dot.addEventListener(type, () => {
          if (drag?.handle === handle) drag = null;
        });
      return { ...handle, dot };
    });
    element.replaceChildren(...handles.map(({ dot }) => dot));
  }

  function applyDrag(camera, rect, free) {
    const { handle, dx, dy, offset } = drag;
    if (!dx && !dy) return;
    drag.dx = 0;
    drag.dy = 0;
    // 関節を通り、カメラに正対する面の上で動かす
    pointer.set(
      ((drag.x + offset[0] - rect.left) / rect.width) * 2 - 1,
      1 - ((drag.y + offset[1] - rect.top) / rect.height) * 2
    );
    ray.setFromCamera(pointer, camera);
    plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), handle.position());
    const target = ray.ray.intersectPlane(plane, new THREE.Vector3());
    if (target) onChange(handle.move(target, { camera, dx, dy, rect }, free));
  }

  return {
    element,
    // 腰の位置 [左, 上, 前]（%）。求められなければ null
    readHips: () => hips?.read() ?? null,
    // 腰を動かしたときの { 関節: 値 }。fromRest: 足を、立っているときの位置から動かす
    moveHips: (position, free, fromRest = false) =>
      hips ? hips.move(position, fromRest ? hips.restFeet() : hips.feet(), free) : {},
    // 姿勢とカメラが決まった後に、毎フレーム呼ぶ。editable が false の間は点を隠す。free: 可動域で制限しない
    update(camera, { selected, editable, free }) {
      const context = getContext();
      element.hidden = !editable || !context.rig;
      if (element.hidden) {
        drag = null;
        return;
      }
      if (context.rig !== current) build(context);
      const rect = canvas.getBoundingClientRect();
      const cover = panel.getBoundingClientRect();
      if (drag) applyDrag(camera, rect, free);
      const shown = [];
      for (const { joint, finger, position, dot } of handles) {
        const point = position().project(camera);
        const x = rect.left + ((point.x + 1) / 2) * rect.width;
        const y = rect.top + ((1 - point.y) / 2) * rect.height;
        const covered = x > cover.left && x < cover.right && y > cover.top && y < cover.bottom;
        const crowded =
          finger && drag?.handle.joint !== joint && shown.some((p) => Math.hypot(p[0] - x, p[1] - y) < FINGER_GAP);
        const inView = Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && Math.abs(point.z) <= 1;
        const hidden = !inView || covered || crowded;
        if (!hidden) shown.push([x, y]);
        dot.style.visibility = hidden ? 'hidden' : '';
        if (hidden) continue;
        dot.style.left = `${x}px`;
        dot.style.top = `${y}px`;
        dot.classList.toggle('selected', joint === selected);
      }
    }
  };
}
