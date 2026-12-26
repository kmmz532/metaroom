// 椅子や床に座る動作。座るときは「椅子の前まで歩く → 振り向く → 腰を下ろす」、立つときは「立ち上がる」の順に進める。
// phase: none（立っている）/ approach / turn / lower / seated / rise
//
//   const state = createSitState();   // createMovement の sitting.state にも同じものを渡す
//   createSitting({ state, actor, seats, hipY, ... })
//     seats(): 椅子の一覧 { x, wz, seatY, faceYaw, approachYaw?, frontEdgeDistance? }
//       座面の前端（frontEdgeDistance）は、省略すると座るときに実際の形から測る。
//       足の置き方は、床から座面までの高さとアバターの脚の長さから決まる（pose.js の chairLegs）
//     body(): アバターの { rig, root }。尻と太ももの厚みを測り、座面に沈まない位置へ座る。省略すると脚の長さから見積もる
//     hipY(): 立ったときの股関節の高さ / walkSpeed: 椅子へ歩く速さ（数か、数を返す関数）
//     movement: { jumping(), isProne(), leaveProne(), resolveCollisions(pos), advanceGait(dt, speed) }
//     canSit(seat): 座れるか（false で取りやめる） / canStand(): 立てるか
//     isSeatOccupied(seat): ほかの参加者が座っているか / onSeated(seat): 腰が座面に着いたとき
import * as THREE from 'three';
import { FLOOR_SIT_HEIGHT } from '../avatar/pose.js';
import { seatFit } from '../avatar/seat-fit.js';
import { wrapAngle } from '../util.js';
import { measureSeatShape } from './seat-edge.js';

export const SIT_RANGE = 0.9; // 座る動作を始められる、座面の中心からの距離（m）
const SIT_FRONT = 0.42; // 椅子の前で振り向く位置（座面中心からの距離）
const SEAT_BACK = 0.05; // 座面の中心から後ろへ下がって座る距離の上限
const SIT_DURATION = 0.9;
const SIT_CONTACT = 0.72; // 腰が座面に触れ始める時点（SIT_DURATION に対する割合）
const RISE_DURATION = 0.75;

export function seatFront(seat) {
  const yaw = seat.approachYaw ?? seat.faceYaw;
  const distance = seat.approachDistance ?? SIT_FRONT;
  return { x: seat.x + Math.sin(yaw) * distance, z: seat.wz + Math.cos(yaw) * distance };
}

export function createSitState() {
  return {
    active: false,
    phase: 'none',
    seat: null,
    blend: 0,
    t: 0,
    hipHeight: 0, // 椅子に座ったときの、床から股関節までの高さ（立ったときの股関節の高さに対する割合）
    front: new THREE.Vector3(),
    seatPos: new THREE.Vector3()
  };
}

export function createSitting({
  state = createSitState(),
  actor,
  seats = () => [],
  hipY = () => 0.8,
  body = () => null,
  walkSpeed = 1.6,
  movement,
  spatial = null,
  canSit = () => true,
  canStand = () => true,
  isSeatOccupied = () => false,
  onSeated = () => {},
  onStood = () => {},
  showToast = () => {},
  t = (key) => key
}) {
  const sitState = state;
  let occupiedNoticeShown = false;
  let fitted = null; // 体に合わせて求めた腰の位置 { rig, hip, lift, inset, measured }

  function nearestSeat() {
    let best = null;
    let bestD = SIT_RANGE;
    occupiedNoticeShown = false;
    for (const seat of seats()) {
      // Seats on another storey must not be offered just because their XZ
      // coordinates overlap. seatY is the world-space cushion height; a
      // seated avatar's feet are normally 0.2–0.8 m below it.
      if (spatial && !spatial.canReachSeat(seat, { horizontalRange: SIT_RANGE })) continue;
      const seatRise = seat.seatY - actor.position.y;
      if (seatRise < 0.15 || seatRise > 1.1) continue;
      const d = Math.hypot(seat.x - actor.position.x, seat.wz - actor.position.z);
      if (d >= bestD) continue;
      if (isSeatOccupied(seat)) {
        occupiedNoticeShown = true;
        continue;
      }
      bestD = d;
      best = seat;
    }
    return best;
  }
  // 床に座る。その場で、今の向きのまま腰を下ろす
  function sitOnFloor({ faceYaw = actor.rotation.y, back = 0.08 } = {}) {
    // 空中では座らない（着地までジャンプの処理が高さを動かすため）
    const floorY = movement.getSupportHeight?.(actor.position, 0.12) ?? spatial?.getCurrentSupport()?.y ?? 0;
    if (movement.jumping() || !canSit(null) || Math.abs(actor.position.y - floorY) > 0.12) return null;
    const fromProne = movement.isProne();
    if (fromProne) movement.leaveProne();
    Object.assign(sitState, { active: true, phase: fromProne ? 'lower' : 'turn', t: 0 });
    sitState.seat = { floor: true, faceYaw, hasMonitor: false };
    sitState.front.set(actor.position.x, floorY, actor.position.z);
    // 脚を前へ伸ばすため、お尻はその場より少しだけ後ろに着く
    const seatBack = fromProne ? 0 : back;
    sitState.seatPos.set(
      actor.position.x - Math.sin(faceYaw) * seatBack,
      floorY - (1 - FLOOR_SIT_HEIGHT) * hipY(),
      actor.position.z - Math.cos(faceYaw) * seatBack
    );
    movement.resolveCollisions(sitState.seatPos, floorY);
    return sitState.seat;
  }
  function sitDown(seat) {
    if (movement.jumping() || movement.isProne() ||
      seat.seatY - actor.position.y < 0.15 || seat.seatY - actor.position.y > 1.1 ||
      (spatial && !spatial.canReachSeat(seat, { horizontalRange: SIT_RANGE })) || !canSit(seat)) return;
    if (isSeatOccupied(seat)) {
      showToast(t('metaroom.sit.occupied'));
      return;
    }
    Object.assign(sitState, { active: true, phase: 'approach', seat });
    sitState.front.set(0, actor.position.y, 0);
    const { edge, rise = 0 } = measureSeatShape(seat, actor);
    sitState.frontEdge = seat.frontEdgeDistance ?? edge;
    sitState.seatRise = rise;
    fitted = null;
    refreshSeatTargets(true);
    // 机の下に入り込まないよう、振り向く位置は当たり判定の外に置く
    movement.resolveCollisions(sitState.front, actor.position.y);
  }
  // 体の形に合わせて腰の位置を決める。変わったら true を返す。
  // アバターの準備が終わる前に座った場合は測れるまで繰り返し、座っている間にアバターが変わった場合は測り直す
  function fitBody() {
    const worn = body(), hip = hipY();
    if (fitted?.measured && fitted.rig === worn?.rig && fitted.hip === hip) return false;
    const { seat, frontEdge, seatRise } = sitState;
    // 股関節を座面中心より少し背もたれ寄りに置く。奥行きのある座面では、膝が前端より先に出る位置まで前へ寄せる
    const { lift, inset, measured } = seatFit({
      ...worn, hipY: hip, height: seat.seatY + seatRise - sitState.front.y, reach: (frontEdge ?? Infinity) + SEAT_BACK
    });
    const changed = !fitted || fitted.lift !== lift || fitted.inset !== inset || fitted.hip !== hip;
    fitted = { rig: worn?.rig, hip, lift, inset, measured };
    sitState.seatBack = Math.min(SEAT_BACK, inset - (frontEdge ?? 0));
    sitState.hipRise = seatRise + lift;
    return changed;
  }
  // 座席の現在位置から、立つ位置（front）と座る位置（seatPos）を読み直す。
  // 座席が動くオブジェクトに取り付けられている（attachSeat）場合や、
  // 座席の座標が書き換えられた場合、座ったアバターは座席に追従する。
  // 静止した座席では何もしない（当たり判定で寄せたfrontを戻さないため）。
  function refreshSeatTargets(force = false) {
    const seat = sitState.seat;
    if (!seat || seat.floor) return;
    const now = { x: seat.x, wz: seat.wz, seatY: seat.seatY, faceYaw: seat.faceYaw };
    const prev = sitState.seatSnapshot;
    const moved = force || !prev || prev.x !== now.x || prev.wz !== now.wz ||
      prev.seatY !== now.seatY || prev.faceYaw !== now.faceYaw;
    if (moved) {
      if (prev) sitState.front.y += now.seatY - prev.seatY;
      sitState.seatSnapshot = now;
      const front = seatFront(seat);
      sitState.front.x = front.x;
      sitState.front.z = front.z;
    }
    if (!fitBody() && !moved) return;
    sitState.seatPos.set(
      seat.x - Math.sin(seat.faceYaw) * sitState.seatBack,
      seat.seatY + sitState.hipRise - hipY(),
      seat.wz - Math.cos(seat.faceYaw) * sitState.seatBack
    );
    sitState.hipHeight = Math.round((sitState.seatPos.y - sitState.front.y) / hipY() * 1000) / 1000 + 1;
  }
  function standUp() {
    if (!canStand()) return;
    if (sitState.phase !== 'seated' && sitState.phase !== 'lower') return;
    // 腰を下ろす途中なら、その高さから立ち上がる
    sitState.t = sitState.phase === 'lower' ? 1 - sitState.t : 0;
    sitState.phase = 'rise';
  }
  function cancel() {
    sitState.active = false;
    sitState.phase = 'none';
    sitState.seatSnapshot = null;
  }
  // 座るキー: 近くに椅子があればそこへ、なければ床に座る。座っていれば立つ
  function toggle({ allowSeats = true } = {}) {
    if (sitState.active) return standUp();
    const seat = movement.isProne() || !allowSeats ? null : nearestSeat();
    if (seat) sitDown(seat);
    else if (occupiedNoticeShown) showToast(t('metaroom.sit.occupied'));
    else sitOnFloor();
  }
  function turnToward(yaw, dt, rate) {
    const diff = wrapAngle(yaw - actor.rotation.y);
    actor.rotation.y += diff * Math.min(1, dt * rate);
    return Math.abs(diff);
  }
  // 腰の高さと前後位置を別々の曲線で動かす（先にお尻を後ろへ引き、そのあと腰を落とす）
  function placeOnSitCurve(k) {
    const back = THREE.MathUtils.smootherstep(k, 0, 0.7);
    const down = THREE.MathUtils.smootherstep(k, 0.15, 1);
    actor.position.x = THREE.MathUtils.lerp(sitState.front.x, sitState.seatPos.x, back);
    actor.position.z = THREE.MathUtils.lerp(sitState.front.z, sitState.seatPos.z, back);
    actor.position.y = THREE.MathUtils.lerp(sitState.front.y, sitState.seatPos.y, down);
    sitState.blend = THREE.MathUtils.smootherstep(k, 0, 0.85);
  }
  // 座る・立つ動作を進める。歩いて椅子へ向かっている間は true を返す（歩行ポーズに使う）
  function update(dt, wantsToMove) {
    if (sitState.active) refreshSeatTargets();
    switch (sitState.phase) {
      case 'approach': {
        // 移動の入力があれば座るのをやめる
        if (wantsToMove) {
          cancel();
          return false;
        }
        const dx = sitState.front.x - actor.position.x;
        const dz = sitState.front.z - actor.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.03) {
          sitState.phase = 'turn';
          return false;
        }
        const speed = typeof walkSpeed === 'function' ? walkSpeed() : walkSpeed;
        const step = Math.min(dist, speed * dt);
        actor.position.x += (dx / dist) * step;
        actor.position.z += (dz / dist) * step;
        turnToward(Math.atan2(dx, dz), dt, 12);
        movement.advanceGait(dt, speed);
        return true;
      }
      case 'turn':
        if (wantsToMove) cancel();
        else if (turnToward(sitState.seat.faceYaw, dt, 9) < 0.06) {
          sitState.phase = 'lower';
          sitState.t = 0;
        }
        return false;
      case 'lower': {
        const before = sitState.t;
        sitState.t = Math.min(1, sitState.t + dt / SIT_DURATION);
        if (before < SIT_CONTACT && sitState.t >= SIT_CONTACT) onSeated(sitState.seat);
        turnToward(sitState.seat.faceYaw, dt, 10);
        placeOnSitCurve(sitState.t);
        if (sitState.t >= 1) sitState.phase = 'seated';
        return false;
      }
      case 'seated':
        if (wantsToMove) standUp();
        else {
          // 動く座席（乗り物）に追従する。位置はrefreshSeatTargetsが
          // 座席の現在値で更新済み。向きも座席の向きに合わせる。
          if (!sitState.seat.floor) turnToward(sitState.seat.faceYaw, dt, 6);
          placeOnSitCurve(1);
        }
        return false;
      case 'rise':
        sitState.t = Math.min(1, sitState.t + dt / RISE_DURATION);
        placeOnSitCurve(1 - sitState.t);
        if (sitState.t >= 1) {
          actor.position.copy(sitState.front);
          sitState.blend = 0;
          const seat = sitState.seat;
          cancel();
          onStood(seat);
        }
        return false;
      default:
        return false;
    }
  }
  function reset(){cancel();Object.assign(sitState,{seat:null,blend:0,t:0});}
  return { state: sitState, sitDown, sitOnFloor, standUp, toggle, update, reset };
}
