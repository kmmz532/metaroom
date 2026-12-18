// 仲間の体。アバターの表示・歩行・障害物を避けた移動を扱う。行き先は呼び出し側が決める
import * as THREE from 'three';
import { createDefaultAvatar } from '@metaroom/avatar/avatar-convert.js';
import { prepareRemoteAvatar } from '@metaroom/avatar/avatar-remote.js';
import { createAvatarTextures } from '@metaroom/avatar/avatar-textures.js';
import { AvatarController } from 'metaroom/avatar/avatar-controller.js';
import { createDefaultAvatars } from 'metaroom/avatar/default-avatars.js';
import { createOverheadAnchor } from 'metaroom/avatar/overhead-anchor.js';
import { createGait, headLookToward, rigHipY } from 'metaroom/avatar/pose.js';
import { findPath, freeSpotNear, spotBeside } from './path.js';
import { avatarPartPosition } from 'metaroom/player/view-camera.js';
import { createSitting } from 'metaroom/player/sitting.js';
import { companionFearFace } from '../surprised/scared-face.js';

const WALK = 1.9;
const RUN = 3.9;
const CROUCH = 2.35;
const REPLAN_SECONDS = 0.5;
const STUCK_SECONDS = 4;
const TELEPORT = 4; // m。これより離れていれば、滑らせずにすぐ移す
const sameParams = (a, b) => JSON.stringify(a) === JSON.stringify(b);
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
  let actions = 0; // 動作を始めた回数。受け取る側が、同じ動作のやり直しを見分ける
  let count = 0;
  let fearTime=0,previousFear=0;
  let requestedSeat=null,seatBlocked=0;
  const seatActor={position,rotation:{y:0}};
  const sitting=createSitting({
    actor:seatActor,hipY:()=>ref?.controller?.rig?rigHipY(ref.controller.rig,ref.height):.78,
    movement:{jumping:()=>false,isProne:()=>false,resolveCollisions(){},advanceGait(){}}
  });
  function stand(){
    requestedSeat=null;path=null;planAge=Infinity;
    if(['approach','turn'].includes(sitting.state.phase))sitting.reset();
    else sitting.standUp();
  }
  function sit(seat){if(sitting.state.active)return false;requestedSeat=seat;seatBlocked=0;path=null;planAge=Infinity;return true;}
  function seatStatus(){return sitting.state.phase==='seated'?'done':requestedSeat||sitting.state.active?'running':'failed';}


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
  async function setAvatar(model,custom=null) {
    const ticket = ++request;
    let next;
    if (model) {
      next = await avatars.acquire(model);
      try {
        await next.customize(custom);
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

  // intent: { visible, place, friend: { position, yaw }, fixed, goal, reach, accept, run, crouch, rescue, face, turn, lift, action }（companion-game と index.js が作る）
  // world: { boxes(), bounds }
  function update(dt, intent, world, look) {
    let speed = 0;
    const { position: friend, yaw: friendYaw } = intent.friend ?? { position: player.group.position, yaw: player.group.rotation.y };
    const beside = () => {
      const yaw = friendYaw;
      const spot = freeSpotNear(friend, yaw, { boxes: world.boxes(), bounds: world.bounds });
      place(spot, Math.atan2(friend.x - spot.x, friend.z - spot.z));
    };
    visible = intent.visible !== false;
    record.blocked = false;
    if (visible && (intent.place || !placed)) {sitting.reset();requestedSeat=null;beside();}
    if(sitting.state.active){
      seatActor.rotation.y=record.heading;
      const walking=sitting.update(dt,!requestedSeat);
      record.heading=seatActor.rotation.y;
      record.seated=sitting.state.blend;
      render(dt,walking?1.6:0,{...intent,crouch:false},null);
      return;
    }
    record.seated=0;
    if(requestedSeat){
      const seat=requestedSeat,yaw=seat.approachYaw??seat.faceYaw;
      const front={x:seat.x+Math.sin(yaw)*.42,z:seat.wz+Math.cos(yaw)*.42};
      if(distance(position,front)<.18){
        seatActor.rotation.y=record.heading;sitting.sitDown(seat);
        if(!sitting.state.active)requestedSeat=null;
        render(dt,0,{...intent,crouch:false},null);return;
      }
      intent={...intent,goal:front,reach:.16,rescue:false,run:false,crouch:false,face:null};
    }
    let { goal, reach } = intent;
    if (goal && goal === friend) {
      // プレイヤーがその場で向きを変えただけでは、立ち位置を変えない
      if (!slot || distance(slot.from, friend) > 0.8) {
        const at = spotBeside(friend, friendYaw, position, { boxes: world.boxes() });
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
      if(requestedSeat){seatBlocked=path?0:seatBlocked+dt;if(seatBlocked>2)requestedSeat=null;}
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
    position.y = intent.lift ?? 0;
    if (intent.turn) record.heading += intent.turn;
    const near = look && distance(position, friend) < 4 && speed < 0.1 && !intent.fixed;
    render(dt, speed, intent, near ? look : null);
  }

  // ほかの参加者の画面で、ホストから届いた位置へ滑らかに動かす。net は readState の値
  function follow(dt, net, action, shown) {
    visible = shown;
    const gap = distance(position, net.position);
    const blend = !placed || gap > TELEPORT ? 1 : 1 - Math.exp(-12 * dt);
    const before = { x: position.x, z: position.z };
    position.lerp(net.position, blend);
    record.heading += turn(record.heading, net.heading) * blend;
    const speed = placed && blend < 1 && dt > 0 ? distance(before, position) / dt : 0;
    placed = true;
    if (net.count !== count) {
      count = net.count;
      record.action = {};
    }
    record.seated=net.seated??0;
    render(dt, record.seated>.1?0:speed > 0.15 ? speed : 0, { crouch: net.crouch, action }, null);
  }

  function render(dt, speed, intent, look) {
    if (speed > 0) gait.advance(dt, speed);
    gait.blend(dt, speed > 0, speed);
    crouch = THREE.MathUtils.damp(crouch, intent.crouch ? 1 : 0, 14, dt);
    if (record.action.id !== intent.action?.id || (record.action.params !== intent.action?.params && !sameParams(record.action.params, intent.action?.params))) {
      record.actionAt = performance.now();
      actions++;
    }
    record.action = { blink: true, look: [0, 0], ...intent.action };

    const actor = ref && (ref.actor || ref.root);
    if (!actor) return;
    // カメラが体の中に入るときは描かない
    actor.visible = visible && !(camera && distance(camera.position, position) < 0.45);
    if (!visible) return;
    actor.position.copy(position);
    actor.rotation.y = record.heading;
    if (look && ref.rig?.head?.bone) {
      const { yaw, pitch } = headLookToward(ref.rig, actor, look);
      record.action.look = [yaw, pitch];
    }
    const { walk, run, sprint, cycle } = gait.state;
    const fear=record.action.hotelFear??0;
    if(fear!==previousFear)fearTime=0;
    else fearTime+=dt;
    previousFear=fear;
    const expression=fear>0?companionFearFace(ref.controller.expressionTargets??new Map(),fear,fearTime,{waiting:fear<.5,reduced:typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches}):{};
    ref.controller.update(dt, {
      pose: [record.seated, crouch, crouch, 0, walk, run, sprint, cycle],
      action: { ...record.action, ...expression },
      actionAge: (performance.now() - record.actionAt) / 1000
    });
    for (const material of ref.animatedMaterials ?? []) material.update(dt);
  }

  return {
    record,
    setAvatar,
    sit,stand,seatStatus,
    get seat(){return requestedSeat??(sitting.state.active?sitting.state.seat:null);},
    get customization(){return ref?.customization??null;},
    update,
    follow,
    motion: () => ({ crouch: crouch > 0.5 ? 1 : 0, count: actions, seated:record.seated }),
    isVisible: () => Boolean(ref) && visible,
    viewTarget() {
      if (!ref || !visible) return null;
      const { rig, height } = ref;
      const actor = ref.actor || ref.root;
      const head = actor.getWorldPosition(new THREE.Vector3());
      const baseY = head.y;
      head.y += height * .9;
      return { head, baseY, height, heading: actor.rotation.y, partPosition: part => avatarPartPosition(rig, height, part) };
    },
    overhead(target) {
      if (!ref || !visible) return null;
      if (ref.overhead) return ref.overhead(target);
      target.copy(position);
      target.y += ref.height;
      return target;
    },
    hide() {
      visible = false;
      requestedSeat=null;sitting.reset();record.seated=0;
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
