// プレイヤーの移動・姿勢（しゃがむ・ジャンプ・うつ伏せ・床に座ったまま移動）・当たり判定。
// 部屋の形や入力、着席の状態は createMovement に渡す。
//
//   player: プレイヤーの Group / radius: 体の半径（m）
//   world: {
//     clampToRoom(pos, radius): いる場所の範囲に収める。家具などの当たり判定を使う場所なら true を返す
//     colliders(): 当たり判定の箱の配列 { minX, maxX, minZ, maxZ, topY?, round?, polygon? }
//     supports(): 乗れる箱の配列（topY を持つもの）
//     ceiling: 天井の高さ
//   }
//   avatarHeight(): アバターの身長
//   view: { firstPerson(), secondPerson(), yaw() }
//   input: { sprintHeld(), setSprintHeld(on), sneakHeld(), showCrouch(on), showProne(on) }
//   sitting: { state, standUp() }  state は { active, phase, seat, seatPos, front }
//   canChangePosture(): 姿勢を変えられるか / canLieDown(): うつ伏せになれるか
//   canStandFromProne(): 省略可。ジャンプのキーでうつ伏せから起きられるか
//   onTurn(yaw): 省略可。乗っている足場が回った角度（視点を合わせるため）
//   advanceGait(dt, speed, slope) / playFootstep(volume, side) / showToast(text) / t(key, values)
//   hooks: フック（player:speed） / controllers: movement の登録先（移動を引き受ける動き）
import * as THREE from 'three';
import { resolveColliderXZ } from '../physics/collision.js';
import { createRide } from './ride.js';
import { createSpatialQuery } from './spatial.js';
import { wrapAngle, dampHeading } from '../util.js';

// 移動速度（m/s）。メニューの「速度」で選ぶ
export const SPEEDS = [1.0, 1.6, 2.15, 3.0, 4.2];
export const CROUCH_SPEED = 0.8;
const DEEP_CROUCH_SPEED = 0.6;
const CRAWL_SPEED = 0.62;
const SCOOT_SPEED = 0.45; // 床に座ったまま移動する速さ（m/s）
const JUMP_SPEED = 4.4;
const GRAVITY = 9.8;
const STEP_HEIGHT = 0.12; // 歩いたまま上り下りできる段の高さ（m）
const STEP_REACH = 0.12; // 低い段に足が掛かる、体の中心からの距離（m）
const STEP_SPEED = 0.8; // 立ち止まっているときに段で体を上げ下げする速さ（m/s）
// 歩きながら段を上り下りするとき、横の速さに対して体を上げ下げする割合。
// 固定の速さだと、歩行・走行の速さに持ち上げが追いつかず、段が壁になって
// 横移動まで止まる（階段だけ遅くなる）。踏み面の浅い段でも追いつくよう、
// 横の速さに比例させる。0.75 は、段高 0.12m・踏み面 0.16m の急な段の勾配。
const STEP_SLOPE = 0.75;
export const JUMP_SECONDS = (2 * JUMP_SPEED) / GRAVITY; // 平らな床で跳んでから着くまで

export function createMovement(ctx) {
  const { player, radius, world, view, input, sitting, hooks, controllers, t } = ctx;
  const spatial = ctx.spatial ?? createSpatialQuery({ actor: player, supports: () => world.supports() });
  const sitState = sitting.state;
  const ride = createRide({ actor: player, sitState, onTurn: ctx.onTurn });
  const tmpForward = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpMove = new THREE.Vector3();
  const proneProbe = new THREE.Vector3();
  const proneCandidate = new THREE.Vector3();
  const PRONE_PARTS = [-0.49, -0.25, 0, 0.25, 0.49]; // 伏せた体のうち当たりを調べる位置（身長に対する割合）

  // 外から読む状態。blend はアバターの姿勢に使う（0〜1）
  const state = { speedLevel: 2, crouchBlend: 0, deepCrouchBlend: 0, proneBlend: 0 };
  const jump = { active: false, vy: 0, t: 0 };
  let crouching = false;
  let wasCrouchKeyHeld = false;
  let deepCrouch = false; // しゃがむキーとタッチボタンでは押すたびに深いしゃがみを切り替える
  let prone = false;
  // 直前の横移動で段の上げ下げを済ませたか。高さの更新（updateCrouchJump）は
  // 横移動より先に呼ばれるため、段への踏み込みは横移動の直後に処理し、
  // 次の高さ更新では二重に上げ下げしない。
  let steppedHorizontally = false;

  const SPEED_LEVELS = SPEEDS.map((speed, i) => ({ label: t(`metaroom.speed.${i}`), speed }));
  const WALK_SPEED = SPEEDS[2];

  function setSpeedLevel(i) {
    if (!Number.isInteger(i) || i < 0 || i >= SPEED_LEVELS.length) return false;
    if (!hooks.applyFilters('player:speed-selection-enabled', true)) return false;
    state.speedLevel = i;
    ctx.showToast(t('metaroom.speed.changed', { label: SPEED_LEVELS[i].label }));
    return true;
  }
  // 走るキー（または二度押し）で加速し、しゃがむ間は遅くする。プラグインはフック player:speed で変えられる
  function currentMoveSpeed(dt = 0) {
    if (crouching) return hooks.applyFilters('player:crouch-speed',deepCrouch ? DEEP_CROUCH_SPEED : CROUCH_SPEED);
    const level = input.sprintHeld() ? (state.speedLevel < 3 ? 3 : 4) : state.speedLevel;
    return hooks.applyFilters('player:speed', SPEEDS[level], { dt, sprint: input.sprintHeld(), level });
  }

  // 乗っている足場が、部屋の範囲の外へ出ているか
  const roomProbe = new THREE.Vector3();
  const inRoom = (x, z) => {
    world.clampToRoom(roomProbe.set(x, 0, z), 0);
    return Math.abs(roomProbe.x - x) < 1e-6 && Math.abs(roomProbe.z - z) < 1e-6;
  };
  const leavesRoom = () => ride.leaves(inRoom);

  // 範囲の外と、壁・家具にめり込んだ位置を、めり込みの最も浅い方向へ押し戻す
  // step: 上れる段の高さ
  // colliders: 続けて何か所も調べるときに、一度求めた一覧を渡す（省略すると、そのつど求める）
  function resolveCollisions(pos, footY = 0, colliders = null, crawling = false, seated = false, step = 0) {
    const r = radius;
    if (!leavesRoom() && !world.clampToRoom(pos, r)) return;
    for (const c of colliders ?? world.colliders()) {
      // Cheap AABB broad phase: most stairs/furniture are nowhere near the
      // player. Avoid vertical checks and polygon/circle narrow-phase work.
      if (pos.x < c.minX - r || pos.x > c.maxX + r ||
          pos.z < c.minZ - r || pos.z > c.maxZ + r) continue;
      if (crawling && c.pronePass) continue;
      if (seated && c.seatedPass && ctx.avatarHeight() * 0.70 <= c.clearance) continue;
      // Elevated floors must not block an actor who fits entirely underneath.
      if (c.minY !== undefined && footY + ctx.avatarHeight() <= c.minY + 1e-6) continue;
      if (footY + (c.topY === undefined ? 0 : step) >= (c.topY ?? c.height ?? Infinity) - 1e-6) continue;
      // hard は全部押し戻し、soft（身体・柔らかい物）は一部だけ押し戻して押し合う
      resolveColliderXZ(pos, c, r);
    }
  }

  const isProne = () => prone || state.proneBlend > 0;

  // 腰だけでなく頭と脚の先まで、立位と同じ壁・家具の判定を使う
  function hasProneSpace(pos, yaw, allColliders = world.colliders()) {
    // 柔らかい判定（身体など）は、横になる場所を塞がない
    const colliders = allColliders.filter((c) => c.mode !== 'soft');
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const height = ctx.avatarHeight();
    for (const part of PRONE_PARTS) {
      const x = pos.x + sin * height * part;
      const z = pos.z + cos * height * part;
      proneProbe.set(x, 0, z);
      resolveCollisions(proneProbe, 0, colliders, true);
      if (Math.abs(proneProbe.x - x) > 1e-6 || Math.abs(proneProbe.z - z) > 1e-6) return false;
    }
    return true;
  }

  // Teleports / new attempts must not retain a previous movement pose.
  function resetPosture() {
    ride.set(null);
    prone=false;deepCrouch=false;crouching=false;wasCrouchKeyHeld=false;steppedHorizontally=false;
    Object.assign(state,{crouchBlend:0,deepCrouchBlend:0,proneBlend:0});
    Object.assign(jump,{active:false,vy:0,t:0});
    input.showProne(false);input.showCrouch(false);input.setSprintHeld(false);
  }
  function leaveProne() {
    prone = false;
    input.showProne(false);
  }

  // 横になる・起きる操作が、今できるか
  const canToggleProne = () =>
    (prone && (ctx.canStandFromProne?.() ?? true)) ||
    (!prone && ctx.canLieDown() &&
      !sitState.active &&
      !jump.active &&
      player.position.y === 0 &&
      hasProneSpace(player.position, player.rotation.y));

  function toggleProne() {
    if (prone) {
      if (ctx.canStandFromProne?.() ?? true) leaveProne();
      return;
    }
    if (!ctx.canLieDown() || sitState.active || jump.active) return;
    if (player.position.y !== 0 || !hasProneSpace(player.position, player.rotation.y)) {
      ctx.showToast(t('metaroom.prone.noSpace'));
      return;
    }
    prone = true;
    deepCrouch = false;
    input.setSprintHeld(false);
    input.showCrouch(false);
    input.showProne(true);
  }

  const canChangePosture = () => !jump.active && ctx.canChangePosture();

  function toggleDeepCrouch() {
    if (!canChangePosture()) return;
    if (sitState.phase === 'seated') {
      sitting.standUp();
    } else if (sitState.active && sitState.phase !== 'rise') {
      return;
    }
    if (prone) {
      if (!(ctx.canStandFromProne?.() ?? true)) return;
      toggleProne();
    }
    deepCrouch = !deepCrouch;
    input.showCrouch(deepCrouch);
  }

  function supportAt(pos, step = 0, contactRadius = step > 0 ? Math.min(radius, STEP_REACH) : 0) {
    // A foot can contact the next tread before the actor's centre passes its edge.
    // Keep ordinary floor/seat queries exact, and do not expand airborne contacts.
    return spatial.getSupportAt(pos, { maxRise: step, contactRadius });
  }
  // 足元に床がない所の高さ。地上は0。地下（0より低い所）では、床の準備が整うまで今の高さにとどめる
  const openGround = ({ y }) => (y < -STEP_HEIGHT ? y : 0);
  const supportHeight = (pos, step) => supportAt(pos, step)?.y ?? openGround(pos);

  // 段の上へ体を上げ下げする。horizontalSpeed は今の横移動の速さ（m/s）で、
  // 歩く・走る速さに比例して持ち上げるので、階段で横移動が止まらない。
  // 上れる段差を超えているときは何もせず false を返す（落下の判定は呼び出し側）。
  function applyStepLift(dt, horizontalSpeed = 0) {
    const pos = player.position;
    const floorY = supportHeight(pos, STEP_HEIGHT);
    if (Math.abs(pos.y - floorY) > STEP_HEIGHT + 1e-6) return false;
    const liftSpeed = Math.max(STEP_SPEED, horizontalSpeed * STEP_SLOPE);
    pos.y += THREE.MathUtils.clamp(floorY - pos.y, -liftSpeed * dt, liftSpeed * dt);
    return true;
  }

  function startJump() {
    // 伏せている間（起き上がる途中を含む）は跳ばずに起きる
    if (isProne()) {
      if (prone && (ctx.canStandFromProne?.() ?? true)) toggleProne();
      return;
    }
    if (!canChangePosture() || sitState.active || hooks.applyFilters('player:low-clearance', false)) return;
    deepCrouch = false;
    input.showCrouch(false);
    jump.active = true;
    jump.vy = JUMP_SPEED;
    jump.t = 0;
    ctx.playFootstep(1, 1);
  }

  // 姿勢の変化と、ジャンプ・落下。busy は、ドアをくぐるなど高さを変えない間（真のとき）
  function updateCrouchJump(dt, busy = false) {
    if (busy) ride.set(null);
    else ride.carry();
    const transition = dt / 0.48;
    state.proneBlend += THREE.MathUtils.clamp(Number(prone) - state.proneBlend, -transition, transition);

    const crouchHeld = input.sneakHeld();
    const canAdjust = canChangePosture();
    if (crouchHeld && !wasCrouchKeyHeld && canAdjust && sitState.phase === 'seated') sitting.standUp();
    wasCrouchKeyHeld = crouchHeld;

    // 腰を下ろす間は元のしゃがみ量を保ち、着座の進み具合でポーズを補間する
    const lowering = sitState.active && sitState.phase !== 'seated' && sitState.phase !== 'rise';
    const lowClearance = hooks.applyFilters('player:low-clearance', false);
    crouching = !prone && ((crouchHeld || deepCrouch) && canAdjust || lowClearance) && (!sitState.active || sitState.phase === 'rise');
    if (sitState.phase === 'seated' || (prone && state.proneBlend === 1)) {
      if (deepCrouch) input.showCrouch(false);
      deepCrouch = false;
      state.crouchBlend = 0;
      state.deepCrouchBlend = 0;
    } else if (!lowering && !prone) {
      const deepRequested = lowClearance || hooks.applyFilters('player:crouch-depth', deepCrouch);
      state.deepCrouchBlend = THREE.MathUtils.damp(state.deepCrouchBlend, deepRequested && crouching ? 1 : 0, 10, dt);
      state.crouchBlend = THREE.MathUtils.damp(state.crouchBlend, crouching ? 1 : 0, 12, dt);
    }
    if (crouching || isProne()) input.setSprintHeld(false);
    if (sitState.phase === 'seated') ride.sitOn(sitState.seat);
    if (sitState.active || busy) return;
    const pos = player.position;
    // 落ちている間は、1段分まで上の床にも着く（上がってくる床や、後から現れた床の中へ落ちない）
    const ground = jump.active ? supportAt(pos, jump.vy <= 0 ? STEP_HEIGHT : 0, 0) : supportAt(pos, STEP_HEIGHT);
    const floorY = ground?.y ?? openGround(pos);
    if (!jump.active) {
      if (Math.abs(pos.y - floorY) <= STEP_HEIGHT + 1e-6) {
        ride.set(ground?.support);
        // 横移動の直後に段の上げ下げを済ませたフレームでは、ここでは繰り返さない
        if (!steppedHorizontally) applyStepLift(dt);
        steppedHorizontally = false;
        return;
      }
      steppedHorizontally = false;
      jump.active = true;
      jump.vy = 0;
      jump.t = 0;
    }
    jump.t += dt;
    const nextY = pos.y + jump.vy * dt - 0.5 * GRAVITY * dt * dt;
    jump.vy -= GRAVITY * dt;
    const ceiling = typeof world.ceiling === 'function' ? world.ceiling(pos) : world.ceiling;
    const ceilingY = Math.max(floorY, ceiling - ctx.avatarHeight() - 0.05);
    if (nextY > ceilingY && jump.vy > 0) {
      pos.y = ceilingY;
      jump.vy = 0;
    } else if (nextY <= floorY && jump.vy <= 0) {
      // 跳んでいる間は、離れた足場の動きを保つ
      jump.active = false;
      ride.set(ground?.support);
      pos.y = floorY;
      ctx.playFootstep(1, -1);
      ctx.playFootstep(1, 1);
    } else {
      pos.y = nextY;
    }
  }

  // ジャンプ中の脚の曲げ（0〜1）。踏み切り直後は伸ばし、頂点付近で膝を引き寄せ、着地に向けて伸ばす
  function jumpTuck() {
    if (!jump.active) return 0;
    const u = THREE.MathUtils.clamp(jump.t / JUMP_SECONDS, 0, 1);
    return Math.sin(Math.PI * u) ** 2;
  }

  function scootOnFloor(dt, moveLen) {
    tmpMove.divideScalar(Math.max(moveLen, 1));
    sitState.seatPos.addScaledVector(tmpMove, SCOOT_SPEED * Math.min(moveLen, 1) * dt);
    resolveCollisions(sitState.seatPos, sitState.front.y, null, false, true);
    player.position.x = sitState.seatPos.x;
    player.position.z = sitState.seatPos.z;
    // 進む方へ体を向ける（1人称はカメラの向き）。立つときはその場で立ち上がる
    const yaw = view.firstPerson() ? view.yaw() : Math.atan2(tmpMove.x, tmpMove.z);
    player.rotation.y = dampHeading(player.rotation.y, yaw, dt, 6);
    sitState.seat.faceYaw = player.rotation.y;
    sitState.front.set(sitState.seatPos.x, player.position.y, sitState.seatPos.z);
  }

  function crawl(dt, moveLen) {
    if (!prone || state.proneBlend < 0.95) return false;
    const pos = player.position;
    const moving = moveLen > 0.01;
    const yaw = player.rotation.y;
    const targetYaw = view.firstPerson() ? view.yaw() : moving ? Math.atan2(tmpMove.x, tmpMove.z) : yaw;
    const nextYaw = yaw + wrapAngle(targetYaw - yaw) * Math.min(1, 8 * dt);
    if (!moving && nextYaw === yaw) return false;
    const colliders = world.colliders();
    const turnYaw = hasProneSpace(pos, nextYaw, colliders) ? nextYaw : yaw;
    player.rotation.y = turnYaw;
    if (!moving) return false;
    const speed = CRAWL_SPEED * Math.min(1, moveLen);
    proneCandidate.copy(pos).addScaledVector(tmpMove, (speed * dt) / moveLen);
    if (!hasProneSpace(proneCandidate, turnYaw, colliders)) return false;
    pos.copy(proneCandidate);
    ctx.advanceGait(dt, speed);
    return true;
  }

  // プレイヤーを移動・回転させる。move は画面基準の { forward, right }。移動したかどうかを返す。
  // speed（m/s）と turnRate（向きを変える速さ）は、AIのように速さを自分で決める入力だけが渡す
  function updatePlayerMovement(dt, move) {
    // ドアをくぐる間など、登録された動き（movement の登録先）が移動を引き受ける
    const controller = controllers.values().find((c) => c.active());
    if (controller) return controller.update(dt);
    // 2人称はカメラがアバターの正面側から見ているため、前後左右を反転する
    const yaw = view.yaw();
    const viewSign = view.secondPerson() ? -1 : 1;
    tmpForward.set(Math.sin(yaw) * viewSign, 0, Math.cos(yaw) * viewSign);
    tmpRight.set(Math.cos(yaw) * viewSign, 0, -Math.sin(yaw) * viewSign);
    tmpMove.set(0, 0, 0).addScaledVector(tmpForward, move.forward).addScaledVector(tmpRight, -move.right);

    const moveLen = tmpMove.length();
    if (isProne()) return crawl(dt, moveLen);
    const isMoving = moveLen > 0.01;
    if (sitState.active) {
      if (!(sitState.seat.floor && sitState.phase === 'seated')) return isMoving;
      if (isMoving) scootOnFloor(dt, moveLen);
      return false;
    }
    if (!isMoving) {
      // 1人称で立ち止まっているときも、体をカメラの向きに合わせる
      if (view.firstPerson()) player.rotation.y = yaw;
      return false;
    }
    tmpMove.divideScalar(Math.max(moveLen, 1));
    const speed = (move.speed ?? currentMoveSpeed(dt)) * Math.min(moveLen, 1);
    const beforeY = player.position.y;
    player.position.addScaledVector(tmpMove, speed * dt);
    resolveCollisions(player.position, player.position.y, null, false, false, jump.active ? 0 : STEP_HEIGHT);
    // 段に踏み込んだその場で、横の速さに比例して体を持ち上げる／下ろす。
    // 次フレームの高さ更新まで待つと、その間は段が壁になって横移動が止まる。
    if (!jump.active && applyStepLift(dt, speed)) steppedHorizontally = true;
    // 向きを移動方向へ滑らかに回す（1人称はカメラの向きに合わせる）
    const targetRot = view.firstPerson() ? yaw : Math.atan2(tmpMove.x, tmpMove.z);
    player.rotation.y = dampHeading(player.rotation.y, targetRot, dt, move.turnRate ?? 12);
    // 勾配（横に進んだ距離に対する高さの変化）を姿勢側へ渡し、階段の動きにする
    const slope = jump.active || speed * dt <= 0 ? 0 : THREE.MathUtils.clamp((player.position.y - beforeY) / (speed * dt), -1, 1);
    if (!jump.active) ctx.advanceGait(dt, speed, slope);
    return true;
  }

  return {
    state,
    jump,
    SPEED_LEVELS,
    WALK_SPEED,
    setSpeedLevel,
    resolveCollisions,
    leavesRoom,
    ridePart: () => ride.part, // 乗っている物（THREE.Object3D）。なければ null
    getSupportHeight: (pos = player.position, step = STEP_HEIGHT) => supportHeight(pos, step),
    isProne,
    leaveProne,
    resetPosture,
    canToggleProne,
    toggleProne,
    toggleDeepCrouch,
    startJump,
    updateCrouchJump,
    jumpTuck,
    updatePlayerMovement
  };
}
