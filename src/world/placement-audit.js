// 部屋ごとの配置診断。座席・到着地点・宣言された接近位置に、立てる場所があるかを
// checkPlacement で調べる。知らせるだけで、配置は変えない。
//
// opt-out の書き方（どれか1つでよい）:
//   部屋: room.placement === false / room.placement = { waiver: { reason } }
//         room.placementWaiver = { reason }
//   座席・操作: seat.waiver / seat.placementWaiver / seat.placement === false
//   操作は approach === false / occlusion === false も意図的な非物理操作として除く
import { checkPlacement } from './placement.js';

const BODY_RADIUS = 0.35; // checkPlacement の既定と同じ（m）

const waiverOf = (value) => {
  if (!value || typeof value !== 'object') return null;
  if (value.placement === false) return { reason: 'placement opt-out' };
  const waiver = value.waiver ?? value.placementWaiver ?? value.placement?.waiver;
  return waiver ?? null;
};
const optedOut = (value) => waiverOf(value) !== null;
const hasReason = (waiver) =>
  typeof waiver?.reason === 'string' && waiver.reason.trim().length > 0;

const positionOf = (value) => {
  const point = value?.position ?? value;
  if (!point) return null;
  if (Array.isArray(point)) return point.length === 3 && point.every(Number.isFinite) ? point : null;
  const x = point.x;
  const y = point.y ?? 0;
  const z = point.wz ?? point.z;
  return [x, y, z].every(Number.isFinite) ? [x, y, z] : null;
};

// 座る動作は、座面の中心から SEAT_REACH 以内のどの向きからでも始められる（player/sitting.js の SIT_RANGE）。
// 正面を先頭に、周りの立てる位置を候補とし、1つでも空いていれば座れる配置とみなす
const SEAT_REACH = 0.88;
const SEAT_DISTANCES = [0.42, 0.55, 0.65, 0.78, SEAT_REACH];
const SEAT_SIDES = 16;
export function seatRequirement(seat, index = 0) {
  const yaw = seat.approachYaw ?? seat.faceYaw ?? 0;
  const floorY = seat.floorY ?? Math.max(0, (seat.seatY ?? 0.45) - 0.45);
  return {
    targetId: seat.id ?? `seat:${seat.kind ?? seat.label ?? 'seat'}#${index}@${seat.x},${seat.wz}`,
    kind: 'seat',
    approachPoses: SEAT_DISTANCES.flatMap((distance) => Array.from({ length: SEAT_SIDES }, (_, side) => {
      const angle = yaw + (side / SEAT_SIDES) * Math.PI * 2;
      return { position: [seat.x + Math.sin(angle) * distance, floorY, seat.wz + Math.cos(angle) * distance] };
    })),
    ...(waiverOf(seat) ? { waiver: waiverOf(seat) } : {})
  };
}

function spawnRequirement(spawn, index) {
  const position = positionOf(spawn);
  return {
    targetId: spawn?.id ?? `spawn#${index}`,
    kind: 'spawn',
    approachPoses: position ? [{ position }] : [],
    ...(waiverOf(spawn) ? { waiver: waiverOf(spawn) } : {})
  };
}

// 明示された接近位置（approachTarget）を持つ操作だけを対象にする。
// 接近位置の宣言がない操作は、届く距離の判定が別にあるため除く。
function actionRequirements(interactables, rooms) {
  const byRoom = new Map();
  const seen = new Set();
  for (const [id, entry] of interactables ?? []) {
    let actions;
    try {
      const result = entry?.action?.();
      actions = Array.isArray(result) ? result : [result];
    } catch {
      continue; // 操作の生成に失敗する登録は診断の対象外（起動は止めない）
    }
    for (const action of actions) {
      if (!action || action.approach === false || action.occlusion === false) continue;
      if (action.approachTarget === undefined || action.approachTarget === null) continue;
      // 身体の半径より手前で止まる操作は、その位置に立たない（出入口など）
      if (action.approachStopDistance > BODY_RADIUS) continue;
      if (optedOut(action) && hasReason(waiverOf(action))) continue;
      let target = action.approachTarget;
      try {
        if (typeof target === 'function') target = target(positionOf(action.target) ?? [0, 0, 0], action);
      } catch {
        continue;
      }
      const position = positionOf(target);
      if (!position) continue;
      const roomId = action.room ?? rooms.find(([, room]) => {
        const bounds = room?.bounds;
        return bounds && position[0] >= bounds.minX && position[0] <= bounds.maxX &&
          position[2] >= bounds.minZ && position[2] <= bounds.maxZ;
      })?.[0];
      if (!roomId) continue;
      const key = `${roomId}:${id}:${position.join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const list = byRoom.get(roomId) ?? [];
      list.push({
        targetId: `action:${id}`,
        kind: 'interactable',
        approachPoses: [{ position }],
        ...(waiverOf(action) ? { waiver: waiverOf(action) } : {})
      });
      byRoom.set(roomId, list);
    }
  }
  return byRoom;
}

// rooms: [roomId, room][] / seatsByRoom・spawnsByRoom: { roomId: [...] }
// interactables: [id, entry][]（approachTarget を宣言した操作だけ拾う）
// 戻り値 { checked, skipped, warnings }。warnings は部屋名つきで、
// 呼び出し側が console.warn する。例外は投げない。
export function auditPlacements({ rooms = [], seatsByRoom = {}, spawnsByRoom = {}, interactables = [] } = {}) {
  const checked = [];
  const skipped = [];
  const warnings = [];
  const actionsByRoom = actionRequirements(interactables, rooms);
  for (const [roomId, room] of rooms) {
    const waiver = waiverOf(room);
    if (waiver && hasReason(waiver)) {
      skipped.push({ room: roomId, reason: waiver.reason });
      continue;
    }
    let colliders;
    try {
      colliders = typeof room?.colliders === 'function' ? room.colliders() : room?.colliders;
    } catch {
      colliders = null;
    }
    if (!Array.isArray(colliders)) {
      skipped.push({ room: roomId, reason: 'colliders unavailable at startup' });
      continue;
    }
    const requirements = [
      ...(spawnsByRoom[roomId] ?? []).map((spawn, index) => spawnRequirement(spawn, index)),
      ...(actionsByRoom.get(roomId) ?? [])
    ];
    if (waiver && !hasReason(waiver)) {
      requirements.push({ targetId: roomId, kind: 'room', approachPoses: [], waiver });
    }
    // 問題を示す位置。座席は座面、ほかは立つ位置
    const positions = new Map(requirements.map(({ targetId, approachPoses }) => [targetId, approachPoses[0]?.position]));
    const issues = checkPlacement(requirements, colliders);
    // 座席は、座面の下にある自分の家具のコライダーを除いて確かめる
    // （ベンチに寄って立つ位置は、そのベンチ自体と重なるのが普通）。
    for (const [index, seat] of (seatsByRoom[roomId] ?? []).entries()) {
      const own = (collider) =>
        seat.x >= collider.minX && seat.x <= collider.maxX &&
        seat.wz >= collider.minZ && seat.wz <= collider.maxZ &&
        (collider.topY ?? collider.height ?? Infinity) <= (seat.seatY ?? 0.45) + 0.05;
      const requirement = seatRequirement(seat, index);
      positions.set(requirement.targetId, [seat.x, seat.seatY ?? 0.45, seat.wz]);
      issues.push(...checkPlacement([requirement], colliders.filter((c) => !own(c))));
    }
    if (!requirements.length && !(seatsByRoom[roomId] ?? []).length) {
      skipped.push({ room: roomId, reason: 'no seats, spawns or declared approaches at startup (dynamic room)' });
      continue;
    }
    checked.push(roomId);
    for (const issue of issues) {
      // tight-clearance は「候補のうち1つだけ空いている」意図的な狭さが多く、
      // 起動時の警告としては騒がしいので、塞がっている場合だけ知らせる。
      if (issue.kind === 'tight-clearance') continue;
      warnings.push({ room: roomId, ...issue, position: positions.get(issue.targetId) ?? null });
    }
  }
  return { checked, skipped, warnings };
}

export function warnPlacements(result, warn = console.warn) {
  for (const warning of result.warnings)
    warn(`[placement] ${warning.room} ${warning.targetId}: ${warning.message}`);
  if (result.warnings.length)
    warn(`[placement] ${result.warnings.length} warning(s) in ${[...new Set(result.warnings.map((w) => w.room))].join(', ')} (checked: ${result.checked.join(', ')})`);
  return result;
}
