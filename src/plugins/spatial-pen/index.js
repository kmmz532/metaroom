import * as THREE from 'three';
import { clampHeldAim, heldDirection, heldTarget, lookHeldAim } from '../../avatar/held.js';
import { createPenModel, PEN_RADIUS, PEN_TIP } from './model.js';
import { COLORS, MAX_STROKES, PenStroke, SpatialPen, WIDTHS } from './pen.js';
import { StrokeView } from './stroke-view.js';

export { PEN_RADIUS, PenStroke, SpatialPen };

// ペンを1本置く。共有する規則は pen.js、線の見た目は stroke-view.js。ここは自分の操作と体の動きだけを扱う。
export default function spatialPen({ group, room, bounds, spawn = { x: bounds.minX + 2, z: bounds.minZ + 2 }, key = 'spatial-pen', initialColor = 0 }) {
  return {
    id: key,
    requires: ['portal'],
    setup(context) {
      const portal = context.plugin('portal');
      const actor = context.player.group;
      const hands = context.player.handItems;
      const { entities } = context;
      const active = () => portal.room() === room;
      const rest = new THREE.Vector3(spawn.x, spawn.y ?? 0.95, spawn.z);
      const restRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);

      const strokes = Array.from({ length: MAX_STROKES }, () => new PenStroke());
      strokes.forEach((stroke, i) => entities.place(`${key}.stroke-${i}`, stroke, { view: new StrokeView(stroke), parent: group, prompts: false }));
      const rules = new SpatialPen({ strokes, rest: { x: rest.x, y: rest.y, z: rest.z }, bounds });
      entities.place(key, rules, { position: rest, state: { color: initialColor }, prompts: false });
      const held = () => rules.state.heldBy === entities.selfId;
      // 自分の手元で決まる、握る位置とペン先（世界座標）。規則はこの点を使って線を描く
      const points = { grip: new THREE.Vector3(), tip: new THREE.Vector3() };
      let posed = false;
      for (const name of ['grip', 'tip']) entities.point(`${key}.${name}`, () => (posed && held() ? points[name] : null));

      let busy = false;
      async function perform(name) {
        if (busy) return false;
        busy = true;
        try { return (await entities.perform(rules, name)).ok; }
        finally { busy = false; }
      }
      const model = createPenModel(COLORS[initialColor]);
      const pen = model.group;
      group.add(pen);
      let holdBlend = 0;
      const aim = new THREE.Vector3();
      const grip = new THREE.Vector3();
      const axis = new THREE.Vector3(0, 1, 0);
      const localAim = new THREE.Vector3();
      const tilt = new THREE.Quaternion();
      let look = [0, 0];
      const handPosition = new THREE.Vector3();
      const fingerPosition = new THREE.Vector3();
      // The pen is pinched where the thumb meets the index finger. Avatars without finger bones hold it at the hand.
      function pinchPoint(rig, height, out) {
        let count = 0;
        out.set(0, 0, 0);
        for (const finger of ['thumb', 'index']) {
          let last = null;
          for (const f of rig.rightFingers ?? []) if (f.finger === finger && !(last?.segment > f.segment)) last = f;
          if (!last) continue;
          out.add(last.bone.getWorldPosition(fingerPosition));
          count++;
        }
        if (count) return out.divideScalar(count);
        return rig.rightHand.getWorldPosition(out).addScaledVector(aim, height * .045);
      }
      // The arm follows the view; the held-item keys turn it further.
      const writingAim = (offset) => {
        const [yaw, pitch, roll] = clampHeldAim(offset);
        return clampHeldAim([yaw + look[0], pitch + look[1], roll]);
      };
      const cursor = new THREE.Mesh(new THREE.SphereGeometry(.012, 12, 8), new THREE.MeshBasicMaterial({ color: COLORS[initialColor], transparent: true, opacity: .8, depthWrite: false }));
      cursor.visible = false;
      group.add(cursor);
      context.hooks.filter('player:pose-context', pose => ({ ...pose, heldRight: Math.max(pose.heldRight ?? 0, holdBlend), penGrip: Math.max(pose.penGrip ?? 0, holdBlend), ...(held() ? { heldAim: writingAim(pose.heldAim) } : {}) }));
      context.hooks.filter('multiplayer:action', action => ({ ...action, penHold: Math.max(action.penHold ?? 0, holdBlend) }));
      context.hooks.filter('player:remote-pose-context', (pose, action) => {
        const hold = THREE.MathUtils.clamp(Number(action.penHold) || 0, 0, 1);
        return { ...pose, heldRight: Math.max(pose.heldRight ?? 0, hold), penGrip: Math.max(pose.penGrip ?? 0, hold) };
      });
      context.hooks.filter('multiplayer:receive-action', (action, raw) => ({ ...action, penHold: Number.isFinite(raw.penHold) ? THREE.MathUtils.clamp(raw.penHold, 0, 1) : 0 }));
      const remoteAxis = new THREE.Vector3();
      const remoteRotation = new THREE.Quaternion();
      pen.quaternion.copy(restRotation);
      pen.position.copy(rest);
      context.register('interactable', key, {
        action() {
          const { heldBy } = rules.state;
          if (!active() || !hands.available(key) || (heldBy && !held())) return null;
          return {
            target: pen.position, name: 'お絵かきペン', verb: held() ? '返す' : '拾う', reach: 1.6,
            run: async () => {
              if (held()) { endDraw(); await perform('putBack'); }
              else if (hands.claim(key) && !(await perform('pickUp'))) hands.release(key);
            }
          };
        }
      });
      let pressed = false;
      function endDraw() {
        if (!pressed) return;
        pressed = false;
        void entities.perform(rules, 'draw', false);
      }
      context.hooks.filter('input:primary-start', (handled) => {
        if (handled || !held() || !active()) return handled;
        if (!pressed) {
          pressed = true;
          void entities.perform(rules, 'draw', true);
        }
        return true;
      });
      context.hooks.filter('input:hover', (state, at) => (at && state !== 'press' && held() && active() ? 'busy' : state));
      context.hooks.on('input:primary-end', endDraw);
      const option = (label, run) => context.menu.add('pen', () => ({
        label: label(), visible: () => held() && active(),
        run: () => { void entities.perform(rules, ...run()); }
      }));
      option(() => '色：' + ['赤', '水色', '黄', '白'][rules.state.color], () => ['setColor', (rules.state.color + 1) % COLORS.length]);
      option(() => '太さ：' + ['細', '中', '太'][rules.state.width], () => ['setWidth', (rules.state.width + 1) % WIDTHS.length]);
      option(() => (rules.state.erasing ? 'ペンに戻す' : '消しゴム'), () => ['setErasing', !rules.state.erasing]);
      option(() => '元に戻す', () => ['undo']);
      context.hooks.on('dialog:open', endDraw);
      const tip = new THREE.Vector3();
      // Update the grip before solving the arm and attach the pen before rendering.
      // The generic frame hook runs after player.update has already rendered.
      let frameDt = 0;
      // 置いてあるペンか、ほかの参加者が持つペン
      function showShared(dt) {
        const { tip } = rules.state;
        model.setColor(COLORS[rules.state.color]);
        if (!tip) {
          pen.position.copy(rest);
          pen.quaternion.copy(restRotation);
          return;
        }
        const follow = 1 - Math.exp(-18 * dt);
        const { x, y, z } = rules.position;
        group.worldToLocal(remoteAxis.set(tip.x, tip.y, tip.z)).sub(group.worldToLocal(handPosition.set(x, y, z)));
        pen.position.lerp(handPosition, follow);
        if (remoteAxis.lengthSq() > 1e-8) pen.quaternion.slerp(remoteRotation.setFromUnitVectors(axis, remoteAxis.normalize()), follow);
      }
      const needsFrame = () => rules.state.heldBy !== null || busy || holdBlend > 0.001;
      context.hooks.on('player:before-update', (dt) => {
        frameDt = dt;
        holdBlend = THREE.MathUtils.lerp(holdBlend, active() && held() ? 1 : 0, 1 - Math.exp(-12 * dt));
      }, { active: needsFrame });
      context.hooks.on('player:render', (camera) => {
        const dt = frameDt;
        cursor.visible = false;
        // 競合に負けた場合や参加・退出の後も、手の空きを実際の持ち主に合わせる
        if (held()) hands.claim(key);
        else if (!busy) hands.release(key);
        if (!active() || !held()) {
          endDraw();
          if (held()) void perform('putBack');
        }
        if (!active() || !held() || !camera) {
          posed = false;
          showShared(dt);
          return;
        }
        camera.getWorldDirection(aim);
        look = lookHeldAim(actor.rotation.y, aim);
        const pose = context.player.poseContext();
        const height = pose?.height ?? 1.6;
        const heldAim = clampHeldAim(pose?.heldAim);
        heldDirection(actor.rotation.y, heldAim, aim);
        // VR では、コントローラーが指す向きにペンを向ける
        if (context.player.handDirection) aim.copy(context.player.handDirection);
        heldTarget(actor, height, heldAim, 1, grip);
        group.updateWorldMatrix(true, false);
        localAim.copy(grip).add(aim);
        group.worldToLocal(localAim);
        group.worldToLocal(tip.copy(grip));
        localAim.sub(tip).normalize();
        // Writing grip: the tip points ahead and down, and the pen leans back over the hand towards the shoulder.
        const yaw = actor.rotation.y;
        localAim.multiplyScalar(.8);
        localAim.y -= .5;
        localAim.x += Math.cos(yaw) * .22;
        localAim.z -= Math.sin(yaw) * .22;
        localAim.normalize().applyQuaternion(tilt.setFromAxisAngle(aim, heldAim[2]));
        const rig = pose?.rig;
        if (rig?.rightHand?.isObject3D) group.worldToLocal(tip.copy(pinchPoint(rig, height, handPosition)));
        pen.quaternion.setFromUnitVectors(axis, localAim);
        pen.position.copy(tip);
        tip.addScaledVector(localAim, PEN_TIP);
        group.localToWorld(points.grip.copy(pen.position));
        group.localToWorld(points.tip.copy(tip));
        posed = true;
        const { erasing } = rules.state;
        const ink = erasing ? 0xaaaaaa : COLORS[rules.state.color];
        model.setColor(ink);
        cursor.position.copy(tip);
        cursor.material.color.setHex(ink);
        cursor.scale.setScalar(erasing ? 8 : 1);
        cursor.visible = true;
      }, { active: needsFrame });
      context.onDispose(() => {
        hands.release(key);
        cursor.removeFromParent();
        cursor.geometry.dispose();
        cursor.material.dispose();
        model.dispose();
      });
      return { stop: endDraw };
    }
  };
}
