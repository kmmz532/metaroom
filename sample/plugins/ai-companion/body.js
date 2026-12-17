// 仲間の体。アバターの表示・歩行・障害物を避けた移動を扱う。行き先は呼び出し側が決める
import * as THREE from 'three';
import { createDefaultAvatar } from '@metaroom/avatar/avatar-convert.js';
import { prepareRemoteAvatar } from '@metaroom/avatar/avatar-remote.js';
import { createAvatarTextures } from '@metaroom/avatar/avatar-textures.js';
import { AvatarController } from 'metaroom/avatar/avatar-controller.js';
import { createDefaultAvatars } from 'metaroom/avatar/default-avatars.js';
import { createOverheadAnchor } from 'metaroom/avatar/overhead-anchor.js';
import { createGait, headLookToward } from 'metaroom/avatar/pose.js';
import { findPath, freeSpotNear, spotBeside } from './path.js';

const WALK = 1.9;
const RUN = 3.9;
const CROUCH = 2.35;
const REPLAN_SECONDS = 0.5;
const STUCK_SECONDS = 4;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const turn = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export function createBody({ id, scene, camera, player, renderer, models, onStep }) {
  const position = new THREE.Vector3();
  const textures = createAvatarTextures({ anisotropy: () => renderer.capabilities.getMaxAnisotropy() });
  const avatars = createDefaultAvatars({
    models,
    prepare: () => ({ textures, anisotropy: renderer.capabilities.getMaxAnisotropy() })
  });
  const gait = createGait({ onStep });
  // 参加者の一覧（multiplayer:remotes）の1件と同じ形
  const record = {
    id,
    position,
    heading: 0,
    prone: 0,
    seated: 0,
    avatarHeight: 1.56,
    rightHand: null,
    action: {},
    actionAt: 0,
    overrides: {}
  };
  let ref = null;
  let request = 0;
  let crouch = 0;
  let path = null;
  let planAge = Infinity;
  let stuck = 0;
  let slot = null; // ついて歩くときの立ち位置 { from: 決めたときのプレイヤーの位置, at }
  let placed = false;
  let visible = false;

  const createController = ({ root, actor, rig, height, humanoid }) =>
    new AvatarController({
      root,
      actor: actor || root,
      rig,
      height,
      humanoid,
      resolveEmote: player.resolveEmote,
      applyPose: player.applyPose
    });

  function createBox() {
    const { root, parts } = createDefaultAvatar();
    const actor = new THREE.Group();
    actor.add(root);
    return {
      root,
      actor,
      rig: parts,
      height: 1.56,
      controller: createController({ root, actor, rig: parts, height: 1.56 }),
      release() {
        actor.removeFromParent();
        actor.traverse((node) => {
          node.geometry?.dispose();
          node.material?.dispose();
        });
      }
    };
  }
  // 読み込めたときだけ差し替える。model が null なら箱型のアバターにする
  async function setAvatar(model) {
    const ticket = ++request;
    let next;
    if (model) {
      next = await avatars.acquire(model);
      try {
        await next.customize(null);
        prepareRemoteAvatar(next, { createController });
      } catch (error) {
        next.release();
        throw error;
      }
      next.overhead = createOverheadAnchor(next.root, next.rig, next.height);
    } else next = createBox();
    if (ticket !== request) return next.release();
    ref?.release();
    ref = next;
    const actor = ref.actor || ref.root;
    actor.visible = false;
    scene.add(actor);
    record.avatarHeight = ref.height;
    record.rightHand = ref.controller?.rig?.rightHand ?? null;
  }

  function place(at, yaw) {
    position.set(at.x, 0, at.z);
    record.heading = yaw;
    path = null;
    planAge = Infinity;
    stuck = 0;
    placed = true;
  }

  // intent: { visible, place, fixed, goal, reach, accept, run, crouch, rescue, face, turn, lift, action }（companion-game と index.js が作る）
  // world: { boxes(), bounds }
  function update(dt, intent, world, look) {
    let speed = 0;
    const friend = player.group.position;
    const beside = () => {
      const yaw = player.group.rotation.y;
      const spot = freeSpotNear(friend, yaw, { boxes: world.boxes(), bounds: world.bounds });
      place(spot, Math.atan2(friend.x - spot.x, friend.z - spot.z));
    };
    visible = intent.visible !== false;
    record.blocked = false;
    if (visible && (intent.place || !placed)) beside();
    let { goal, reach } = intent;
    if (goal === friend) {
      // プレイヤーがその場で向きを変えただけでは、立ち位置を変えない
      if (!slot || distance(slot.from, friend) > 0.8) {
        const at = spotBeside(friend, player.group.rotation.y, position, { boxes: world.boxes() });
        slot = { from: { x: friend.x, z: friend.z }, at };
      }
      if (slot.at) {
        goal = slot.at;
        reach = 0.35;
      }
    } else slot = null;
    const done = (p) => distance(p, goal) <= reach && (intent.accept?.(p) ?? true);
    if (visible && intent.fixed) {
      const d = distance(position, intent.fixed);
      const step = Math.min(d, dt * 1.6);
      if (d > 1e-3) {
        position.x += ((intent.fixed.x - position.x) * step) / d;
        position.z += ((intent.fixed.z - position.z) * step) / d;
      }
      speed = d > 0.05 ? 1.6 : 0;
      record.heading += turn(record.heading, intent.fixed.yaw) * Math.min(1, dt * 8);
      path = null;
      planAge = Infinity;
    } else if (visible && goal && !done(position)) {
      planAge += dt;
      if (planAge >= REPLAN_SECONDS) {
        planAge = 0;
        path = findPath(position, goal, { boxes: world.boxes(), bounds: world.bounds, done });
      }
      record.blocked = !path;
      stuck = path ? 0 : stuck + dt;
      if (stuck > STUCK_SECONDS && intent.rescue) beside();
      let left = dt * (intent.crouch ? CROUCH : intent.run ? RUN : WALK);
      const from = { x: position.x, z: position.z };
      while (path?.length && left > 0) {
        const d = distance(position, path[0]);
        const step = Math.min(left, d);
        if (d > 1e-4) {
          position.x += ((path[0].x - position.x) * step) / d;
          position.z += ((path[0].z - position.z) * step) / d;
        }
        left -= step;
        if (step < d || d === 0) {
          if (d === 0) path.shift();
          else break;
        } else path.shift();
      }
      const moved = distance(from, position);
      if (moved > 1e-4) {
        speed = moved / dt;
        record.heading += turn(record.heading, Math.atan2(position.x - from.x, position.z - from.z)) * Math.min(1, dt * 10);
      }
    } else {
      path = null;
      planAge = Infinity;
      stuck = 0;
      if (intent.face) {
        const yaw = Math.atan2(intent.face.x - position.x, intent.face.z - position.z);
        if (Math.abs(turn(record.heading, yaw)) > 0.5) record.turning = true;
        if (record.turning) {
          const rest = turn(record.heading, yaw);
          record.heading += rest * Math.min(1, dt * 5);
          if (Math.abs(rest) < 0.06) record.turning = false;
        }
      }
    }
    if (speed > 0) gait.advance(dt, speed);
    gait.blend(dt, speed > 0, speed);
    crouch = THREE.MathUtils.damp(crouch, intent.crouch ? 1 : 0, 14, dt);
    if (record.action.id !== intent.action?.id || record.action.params !== intent.action?.params)
      record.actionAt = performance.now();
    record.action = { blink: true, look: [0, 0], ...intent.action };

    if (intent.turn) record.heading += intent.turn;
    position.y = intent.lift ?? 0;
    const actor = ref && (ref.actor || ref.root);
    if (!actor) return;
    // カメラが体の中に入るときは描かない
    actor.visible = visible && !(camera && distance(camera.position, position) < 0.45);
    if (!visible) return;
    actor.position.copy(position);
    actor.rotation.y = record.heading;
    if (look && ref.rig?.head?.bone && distance(position, friend) < 4 && speed < 0.1 && !intent.fixed) {
      const { yaw, pitch } = headLookToward(ref.rig, actor, look);
      record.action.look = [yaw, pitch];
    }
    const { walk, run, sprint, cycle } = gait.state;
    ref.controller.update(dt, {
      pose: [0, crouch, crouch, 0, walk, run, sprint, cycle],
      action: record.action,
      actionAge: (performance.now() - record.actionAt) / 1000
    });
    for (const material of ref.animatedMaterials ?? []) material.update(dt);
  }

  return {
    record,
    setAvatar,
    update,
    isVisible: () => Boolean(ref) && visible,
    overhead(target) {
      if (!ref || !visible) return null;
      if (ref.overhead) return ref.overhead(target);
      target.copy(position);
      target.y += ref.height;
      return target;
    },
    hide() {
      visible = false;
      placed = false;
      if (ref) (ref.actor || ref.root).visible = false;
    },
    dispose() {
      request++;
      ref?.release();
      ref = null;
    }
  };
}
