import { advanceEquipment, ITEM_VISIBLE_DRAW, ITEM_READY_DRAW } from '../night-hotel/item-draw.js';
// 仲間の体。移動・着席・姿勢・動作は、プレイヤーと共通の createCharacter が行う。
// ここでは、行き先までの経路を移動の入力に変えることと、アバターの表示を扱う。行き先は呼び出し側が決める
import * as THREE from 'three';
import { dampHeading, wrapAngle, dampSpeed } from 'metaroom/util.js';
import { createDefaultAvatar } from '@metaroom/avatar/avatar-convert.js';
import { prepareRemoteAvatar } from '@metaroom/avatar/avatar-remote.js';
import { createAvatarTextures } from '@metaroom/avatar/avatar-textures.js';
import { createControllerFactory } from 'metaroom/avatar/avatar-controller.js';
import { reducedMotion } from 'metaroom/reduced-motion.js';
import { createDefaultAvatars } from 'metaroom/avatar/default-avatars.js';
import { createOverheadAnchor } from 'metaroom/avatar/overhead-anchor.js';
import { headLookToward, rigHipY } from 'metaroom/avatar/pose.js';
import { clearLine, findPath, freeSpotNear, isFree, spotBeside, START_CLEARANCE } from './path.js';
import { avatarPartPosition } from 'metaroom/player/view-camera.js';
import { withinBoundsXZ } from 'metaroom/player/collision.js';
import { seatFront } from 'metaroom/player/sitting.js';
import { createCharacter, worldMove } from 'metaroom/player/character.js';
import { companionFearFace } from '../surprised/scared-face.js';

import { SPEEDS, CROUCH_SPEED } from 'metaroom/player/movement.js';

const WALK = SPEEDS[2];
const RUN = SPEEDS[4];
const REPLAN_SECONDS = 0.5;
const STUCK_SECONDS = 4;
const GLIDE = 1.6; // 決められた位置（隠れる場所など）へ移る速さ（m/s）
// 経路が箱から離れる最小の距離（出発点の近く）より小さくする。大きいと、経路の通る角で押し戻され続けて動けなくなる
const RADIUS = START_CLEARANCE * 0.9;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const turn = (from, to) => wrapAngle(to - from);

export function createBody({ id, scene, camera, player, renderer, models, onStep }) {
  const textures = createAvatarTextures({ anisotropy: () => renderer.capabilities.getMaxAnisotropy() });
  const avatars = createDefaultAvatars({
    models,
    prepare: () => ({ textures, anisotropy: renderer.capabilities.getMaxAnisotropy() })
  });
  let steering = null; // 今のフレームの { intent, boxes, bounds }
  // 隠れる場所などの決められた位置へは、当たり判定によらず移す（プレイヤーがドアをくぐる間と同じ movement の登録）
  const glide = {
    active: () => Boolean(steering?.intent.fixed),
    update(dt) {
      const { fixed } = steering.intent;
      const d = distance(position, fixed);
      const step = d > 1e-3 ? Math.min(1, (dt * GLIDE) / d) : 0;
      position.x += (fixed.x - position.x) * step;
      position.z += (fixed.z - position.z) * step;
      actor.rotation.y = dampHeading(actor.rotation.y, fixed.yaw, dt, 8);
      if (d <= 0.05) return false;
      character.gait.advance(dt, GLIDE);
      return true;
    }
  };
  const character = createCharacter({
    hipY: () => (ref?.controller?.rig ? rigHipY(ref.controller.rig, ref.height) : 0.78),
    resolveEmote: (emote, params) => player.resolveEmote?.(emote, params),
    onStep,
    movement: {
      radius: RADIUS,
      avatarHeight: () => ref?.height ?? 1.56,
      world: {
        ceiling: Infinity,
        clampToArea(at) {
          const { bounds } = steering;
          at.x = THREE.MathUtils.clamp(at.x, bounds.minX, bounds.maxX);
          at.z = THREE.MathUtils.clamp(at.z, bounds.minZ, bounds.maxZ);
          return true;
        },
        colliders: () => steering.boxes(),
        supports: () => []
      },
      input: {
        sprintHeld: () => false,
        setSprintHeld() {},
        sneakHeld: () => Boolean(steering?.intent.crouch),
        showCrouch() {},
        showProne() {}
      },
      // 低い場所を通れるよう、いつも深くしゃがむ
      hooks: { applyFilters: (name, value) => name === 'player:crouch-depth' || value },
      controllers: { values: () => [glide] }
    }
  });
  const { actor, sitting } = character;
  const { position } = actor;
  // 参加者の一覧（multiplayer:remotes）の1件と同じ形
  const record = {
    id,
    position,
    get heading() { return actor.rotation.y; },
    set heading(yaw) { actor.rotation.y = yaw; },
    get prone() { return character.pose()?.[3] ?? 0; },
    get seated() { return character.pose()?.[0] ?? 0; },
    avatarHeight: 1.56,
    rightHand: null,
    action: {},
    actionAt: 0,
    overrides: {}
  };
  let ref = null;
  let request = 0;
  let path = null;
  let planAge = Infinity;
  let failedGoal = null; // 経路が見つからなかった行き先
  let stuck = 0;
  let slot = null; // ついて歩くときの立ち位置 { from: 決めたときのプレイヤーの位置, at }
  let pace = 0; // 歩く速さ。急に歩き出したり止まったりしないよう、目標の速さへ少しずつ近づける
  let walking = false;
  let lastFriend = null;
  const friendVelocity = { x: 0, z: 0 };
  let placed = false;
  let visible = false;
  let fearTime=0,previousFear=0;
  let requestedSeat=null,seatBlocked=0;
  function stand(){
    requestedSeat=null;path=null;planAge=Infinity;
    if(['approach','turn'].includes(sitting.state.phase))sitting.reset();
    else sitting.standUp();
  }
  function sit(seat){if(sitting.state.active)return false;requestedSeat=seat;seatBlocked=0;path=null;planAge=Infinity;return true;}
  function seatStatus(){return sitting.state.phase==='seated'?'done':requestedSeat||sitting.state.active?'running':'failed';}


  const createController = createControllerFactory(player);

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
  async function setAvatar(model,custom=null, beforeCommit = null) {
    const ticket = ++request;
    let next;
    if (model) {
      next = await avatars.acquire(model);
      try {
        await next.customize(custom);
        prepareRemoteAvatar(next, { createController });
        next.overhead = createOverheadAnchor(next.root, next.rig, next.height);
      } catch (error) {
        next.release();
        throw error;
      }
    } else next = createBox();
    try {
      if (ticket !== request || (beforeCommit && !(await beforeCommit()))) { next.release(); return false; }
      if (ticket !== request) { next.release(); return false; }
    } catch (error) { next.release(); throw error; }
    ref?.release();
    ref = next;
    const actor = ref.actor || ref.root;
    actor.visible = false;
    scene.add(actor);
    record.avatarHeight = ref.height;
    record.rightHand = ref.controller?.rig?.rightHand ?? null;
    return true;
  }

  function place(at, yaw) {
    character.reset();
    requestedSeat = null;
    position.set(at.x, 0, at.z);
    record.heading = yaw;
    path = null;
    planAge = Infinity;
    stuck = 0;
    pace = 0;
    lastHeading = null;
    slot = null;
    walking = false;
    lastFriend = null;
    friendVelocity.x = friendVelocity.z = 0;
    placed = true;
  }

  // intent: { visible, place, friend: { position, yaw }, fixed, goal, reach, accept, run, crouch, rescue, face, turn, jump, action }（companion-game と index.js が作る）
  // world: { boxes(), bounds }
  function update(dt, intent, world, look) {
    // 当たり判定の一覧は、1フレームに1回だけ求める
    let boxes = null;
    steering = { intent, boxes: () => (boxes ??= world.boxes()), bounds: world.bounds };
    const { position: friend, yaw: friendYaw } = intent.friend ?? { position: player.group.position, yaw: player.group.rotation.y };
    const beside = () => {
      const yaw = friendYaw;
      const spot = freeSpotNear(friend, yaw, { boxes: steering.boxes(), bounds: world.bounds });
      place(spot, Math.atan2(friend.x - spot.x, friend.z - spot.z));
    };
    visible = intent.visible !== false;
    record.blocked = false;
    if (visible && (intent.place || !placed)) beside();
    // 座っている間は移動しない。立つのは stand() だけが決める
    const stay=()=>{
      steering.intent={...intent,crouch:false,fixed:null};
      const walking=character.step(dt,null);
      character.act(intent.action?.id,intent.action?.params);
      character.animate(dt,walking);
      show(dt,0,steering.intent,null);
    };
    if(sitting.state.active)return stay();
    if(requestedSeat){
      const seat=requestedSeat,front=seatFront(seat);
      const approachClear=p=>clearLine(p,front,steering.boxes(),.22);
      if(distance(position,front)<=.16&&approachClear(position)){
        sitting.sitDown(seat);
        if(!sitting.state.active)requestedSeat=null;
        return stay();
      }
      intent={...intent,goal:front,reach:.16,accept:approachClear,rescue:false,run:false,crouch:false,face:null};
      steering.intent=intent;
    }
    if (lastFriend && lastFriend.id !== intent.friend?.id) {
      lastFriend = null;
      friendVelocity.x = friendVelocity.z = 0;
      slot = path = null;
      planAge = Infinity;
      stuck = 0;
    }
    if (lastFriend && dt > 0) {
      const k = Math.min(1, dt * 8);
      friendVelocity.x += ((friend.x - lastFriend.x) / dt - friendVelocity.x) * k;
      friendVelocity.z += ((friend.z - lastFriend.z) / dt - friendVelocity.z) * k;
    }
    lastFriend = { id: intent.friend?.id, x: friend.x, z: friend.z };
    let { goal, reach } = intent;
    if (goal && goal === friend) {
      // 止まっている間は、プレイヤーが少し動いただけでは立ち位置を変えない。
      // 歩いている間は立ち位置を先へ動かし続け、着くたびに止まらないようにする
      if (!slot || distance(slot.from, friend) > (walking ? 0.65 : 1.4)) {
        const at = spotBeside(friend, friendYaw, position, { boxes: steering.boxes(), bounds: world.bounds, preferredSide: slot?.at?.side });
        slot = { from: { x: friend.x, z: friend.z }, at };
      }
      if (slot.at) {
        // Keep the chosen side, but translate its target with the moving player.
        goal = { x: slot.at.x + friend.x - slot.from.x, z: slot.at.z + friend.z - slot.from.z };
        reach = 0.35;
      }
    } else slot = null;
    const legs = []; // このフレームの移動。経由点ごとに分ける
    const done = (p) => distance(p, goal) <= reach && (intent.accept?.(p) ?? true);
    if (visible && intent.fixed) {
      legs.push({}); // glide が引き受ける
      path = null;
      planAge = Infinity;
    } else if (visible && goal && !done(position) && !(slot && walking && distance(position, goal) < 0.65 && Math.hypot(friendVelocity.x, friendVelocity.z) > 0.3)) {
      planAge += dt;
      // 行けない場所は全域を調べることになるため、行き先が変わらない間は毎フレーム調べ直さない
      const unreachable = !path && failedGoal && distance(failedGoal, goal) < 0.5;
      if (planAge >= REPLAN_SECONDS || (!path?.length && !unreachable)) {
        planAge = 0;
        path = findPath(position, goal, { boxes: steering.boxes(), bounds: world.bounds, done });
        failedGoal = path ? null : { x: goal.x, z: goal.z };
      }
      record.blocked = !path;
      if(requestedSeat){seatBlocked=path?0:seatBlocked+dt;if(seatBlocked>2)requestedSeat=null;}
      stuck = path ? 0 : stuck + dt;
      if (stuck > STUCK_SECONDS && intent.rescue) beside();
      const rate = intent.moveSpeed ?? (intent.crouch ? CROUCH_SPEED : intent.run ? RUN : WALK);
      const stoppingDistance = Math.max(0, distance(position, goal) - reach);
      const approachRate = slot ? rate : Math.min(rate, Math.sqrt(2 * 5 * stoppingDistance) + .15);
      pace = path ? dampSpeed(pace, approachRate, dt, 5, 8) : 0;
      let at = position;
      let left = dt;
      while (path?.length && left > 1e-9 && pace > 1e-3) {
        const [target] = path;
        const d = distance(at, target);
        if (d < 1e-4) { path.shift(); continue; }
        const time = Math.min(left, d / pace);
        legs.push(worldMove(target.x - at.x, target.z - at.z, { speed: pace, dt: time, turnRate: intent.run ? 8 : 6 }));
        left -= time;
        if (time * pace < d - 1e-9) break;
        at = target;
        path.shift();
      }
      walking = legs.length > 0;
    } else if (visible && slot && goal && Math.hypot(friendVelocity.x, friendVelocity.z) > 0.3) {
      // 立ち位置に追いついた後も、歩き続けるプレイヤーと同じ速さで並んで歩く
      const next = { x: position.x + friendVelocity.x * dt, z: position.z + friendVelocity.z * dt };
      if (withinBoundsXZ(next, world.bounds) && isFree(next, steering.boxes(), 0.22) && clearLine(position, next, steering.boxes(), 0.22)) {
        pace = Math.hypot(friendVelocity.x, friendVelocity.z);
        legs.push(worldMove(friendVelocity.x, friendVelocity.z, { speed: pace, turnRate: 6 }));
        walking = true;
        planAge = Infinity;
      } else {
        walking = false;
        path = null;
        planAge = Infinity;
      }
    } else {
      walking = false;
      pace = 0;
      path = null;
      planAge = Infinity;
      stuck = 0;
      if (intent.face) {
        const yaw = Math.atan2(intent.face.x - position.x, intent.face.z - position.z);
        if (Math.abs(turn(record.heading, yaw)) > 0.5) record.turning = true;
        if (record.turning) {
          const rest = turn(record.heading, yaw);
          record.heading = dampHeading(record.heading, yaw, dt, 5);
          if (Math.abs(rest) < 0.06) record.turning = false;
        }
      }
    }
    if (intent.turn) record.heading += intent.turn;
    if (intent.jump) character.movement.startJump();
    const before = { x: position.x, z: position.z };
    const moving = character.step(dt, legs);
    const speed = dt > 0 ? distance(before, position) / dt : 0;
    // その場で向きを変える間も足を踏みかえる
    const spin = lastHeading === null || dt <= 0 ? 0 : Math.abs(turn(lastHeading, record.heading)) / dt;
    lastHeading = record.heading;
    const shuffling = !moving && visible && !character.movement.jump.active && !intent.fixed && !intent.action?.hotelHidden && spin > .25;
    if (shuffling) character.gait.advance(dt, Math.min(.65, spin * .24));
    character.act(intent.action?.id, intent.action?.params);
    character.animate(dt, moving || shuffling);
    const near = look && distance(position, look) < 4 && speed < WALK * .65 && !intent.fixed;
    const focus = intent.lookTarget;
    if (intent.action?.area === 'night-hotel') {
      const action = { ...intent.action };
      const allowed = !action.hotelHidden && visible;
      const selected = action.hotelHeld || '';
      const equipment = advanceEquipment(equipmentHeld, equipmentDraw, selected, allowed, dt);
      equipmentHeld = allowed ? equipment.held : '';
      equipmentDraw = allowed ? equipment.draw : 0;
      action.hotelLightDraw = equipmentDraw;
      action.hotelHeld = equipmentDraw > ITEM_VISIBLE_DRAW ? equipmentHeld : '';
      action.hotelLight = action.hotelHeld === 'F';
      action.hotelBeam = action.hotelLight && equipment.wanted && equipmentDraw >= ITEM_READY_DRAW;
      intent = { ...intent, action };
    } else { equipmentDraw = 0; equipmentHeld = ''; }
    show(dt, speed, intent, focus && Number.isFinite(focus.y) ? new THREE.Vector3(focus.x, focus.y, focus.z) : near ? look : null);
  }

  // ほかの参加者の画面で、ホストから届いた状態を追う。net は readState の値、action はフックで検査した net.action
  let lastNet = null;
  function follow(dt, net, action, shown) {
    visible = shown;
    if (net !== lastNet) {
      lastNet = net;
      character.receive({ p: net.p, pose: net.pose, action, time: net.time });
    }
    character.follow(dt);
    placed = true;
    show(dt, 0, { action: character.action() }, null);
  }

  let scanRemaining = 0;
  let scanYaw = 0, scanPitch = 0;
  let gazeYaw = 0, gazePitch = 0;
  let lastHeading = null;
  let equipmentDraw = 0;
  let equipmentHeld = '';
  // アバターの表示。視線と表情を決め、姿勢は character が付ける
  function show(dt, speed, intent, look) {
    scanRemaining -= dt;
    record.actionAt = performance.now() - character.actionAge() * 1000;
    // 動作の ID・時刻と体の状態は character のものを使う（終わった動作は送らない）
    record.action = { blink: true, look: [0, 0], ...intent.action, ...character.action() };

    const shown = ref && (ref.actor || ref.root);
    if (!shown) return;
    // カメラが体の中に入るときは描かない
    shown.visible = visible && !(camera && distance(camera.position, position) < 0.45);
    if (!visible) return;
    character.place(ref);
    if (look && ref.rig?.head?.bone) {
      const { yaw, pitch } = headLookToward(ref.rig, shown, look);
      record.action.look = [yaw, pitch];
    } else if (intent.action?.area === 'night-hotel' && !intent.action.hotelHidden && !intent.action.id && !intent.action.look) {
      if (scanRemaining <= 0) {
        scanRemaining = 1.2 + Math.random() * 2.4;
        scanYaw = (Math.random() - .5) * (speed > .1 ? .35 : .65);
        scanPitch = (Math.random() - .5) * .48;
      }
      record.action.look = [scanYaw, scanPitch];
    }
    gazeYaw = THREE.MathUtils.damp(gazeYaw, record.action.look[0], 5, dt);
    gazePitch = THREE.MathUtils.damp(gazePitch, record.action.look[1], 5, dt);
    record.action.look = [gazeYaw, gazePitch];
    if (record.action.hotelBeam && record.action.hotelHeld === 'F') {
      record.action.hotelBeamYaw = Math.atan2(Math.sin(record.heading + record.action.look[0]), Math.cos(record.heading + record.action.look[0]));
      record.action.hotelBeamPitch = record.action.look[1];
    }
    const fear=record.action.hotelFear??0;
    if(fear!==previousFear)fearTime=0;
    else fearTime+=dt;
    previousFear=fear;
    const expression=fear>0?companionFearFace(ref.controller.expressionTargets??new Map(),fear,fearTime,{waiting:fear<.5,reduced:reducedMotion.matches}):{};
    character.render(ref, dt, { ...record.action, ...expression });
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
    pose: character.pose,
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
      requestedSeat=null;character.reset();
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
