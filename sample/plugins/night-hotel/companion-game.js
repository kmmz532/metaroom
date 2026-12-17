// AIの仲間（ai-companion プラグイン）が、ホテルでどう動くかを決める。
// 仲間は party の1人として扱い、鍵を取る・隠れるなどは、参加者と同じ検査（hostAct）を通す。
// 部屋の配置は知っていても、鍵は引き出しや部屋を順に開けて見つかったものだけを取る
import { CHASE_START, circuitOn, closetCode, closetIndex, closetRoom, FINALE_CIRCUITS, finaleReady, firstRoom, hasRoomBit, isChasePhase, isClosetHidden, isEliminated, keyAccessible, livingMembers, objectiveReady, openedDrawers, ROOM_COUNT, roomUnpowered, sideKeyTaken, sideOpen, sideUnlocked } from './game.js';
import { findPath } from '../ai-companion/path.js';
import { atExitApproach, contains } from './world-map.js';

const FOLLOW = 1.7;
const REACH = 0.45;
const HELP_DELAY = 10; // 指示がないとき、プレイヤーが自分で探せるよう手伝い始めるまで待つ秒数
const ACT_PAUSE = 1.2;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const terminal = (phase) => phase === 'failed' || phase === 'complete';
const inDanger = (phase) => ['warning', 'passing', 'rebound'].includes(phase);

// 空いているクローゼット
export function freeClosets(s, rooms) {
  const taken = new Set(s.party.map(([, hidden]) => hidden));
  return rooms.filter((room) => room.number >= Math.max(s.start, firstRoom(s.room)))
    .flatMap((room) => room.closets.map((closet) => ({ room, closet })))
    .filter(({ room, closet }) => !taken.has(closetCode(room.number, closet.index)));
}
// そのうち、at から歩いて行けるもの
export function reachableClosets(list, at, world) {
  const found = new Set();
  findPath(at, at, { ...world, boxes: world.boxes(), done: (p) => {
    for (const item of list) if (distance(p, item.closet.target) <= REACH) found.add(item);
    return found.size === list.length;
  } });
  return [...found];
}
// 客室のクローゼットは扉の中にある。行けるものがないときに開ける扉
export function closetDoor(s, list, at) {
  const doors = list.flatMap(({ room, closet }) => room.sideDoors
    .filter(({ index }) => !sideOpen(s, room.number, index) && (index !== room.plan.sideLocked || sideUnlocked(s, room.number) || sideKeyTaken(s, room.number)))
    .map((door) => ({ room, door, gap: distance(door.target, closet.target) })));
  const near = doors.filter(({ gap }) => gap <= Math.min(...doors.map((d) => d.gap)) + 0.5);
  return near.sort((a, b) => distance(at, a.door.target) - distance(at, b.door.target))[0] ?? null;
}
// 隠れるクローゼットを選ぶ。プレイヤーがまだ隠れていなければ、プレイヤーに近い1つを残す
export function chooseCloset(s, free, at, player, playerId) {
  const playerHidden = Boolean(s.party.find(([id]) => id === playerId)?.[1]);
  const nearest = (from) => free.reduce((best, item) =>
    !best || distance(from, item.closet.target) < distance(from, best.closet.target) ? item : best, null);
  const reserved = playerHidden ? null : nearest(player);
  const others = free.filter((item) => item !== reserved);
  const cost = ({ room, closet }) => distance(at, closet.target) + Math.abs(s.room - room.number) * 3;
  return others.sort((a, b) => cost(a) - cost(b))[0] ?? null;
}

// 鍵を探す次の1手。探し終えていれば null
export function searchTask(s, room, checked = new Set()) {
  const { plan, number } = room;
  if (s.key || !plan.keyPlace || number !== s.room) return null;
  if (plan.keyPlace === 'side') {
    const open = (index) => sideOpen(s, number, index);
    if (open(plan.keySide) && keyAccessible(s, plan, number)) return { kind: 'key', target: room.keyTarget };
    if (room.sideKeyTarget && open(plan.sideKeyRoom) && !sideKeyTaken(s, number) && !sideUnlocked(s, number))
      return { kind: 'side-key', target: room.sideKeyTarget };
    const door = room.sideDoors.find(({ index }) => !open(index) && !checked.has(`side-open:${index}`) &&
      (index !== plan.sideLocked || sideUnlocked(s, number) || sideKeyTaken(s, number)));
    return door ? { kind: 'side-open', index: door.index, target: door.target } : null;
  }
  if (plan.keyPlace === 'drawer' && keyAccessible(s, plan, number)) return { kind: 'key', target: room.keyTarget };
  const drawer = room.drawers.find(({ index }) => !(openedDrawers(s, number) & (1 << index)) && !checked.has(`drawer:${index}`));
  if (drawer) return { kind: 'drawer', index: drawer.index, target: drawer.target };
  return plan.keyPlace === 'drawer' ? null : { kind: 'key', target: room.keyTarget };
}

export function createCompanionGame({ area, session, paused, join, leave, act, boxes, reachable }) {
  let runKey = '';
  let roomNumber = 0;
  let roomTime = 0;
  let phase = '';
  let joined = false;
  let down = false;
  let joinDelay = 0;
  let closet = null; // 入っているか、出る途中のクローゼット
  let refuge = null; // 向かっているクローゼット
  let chooseDelay = 0;
  let pause = 0;
  let exitWait = 0;
  let blocked = 0;
  let gesture = null;
  let placing = true;
  const checked = new Set();

  function reset() {
    joined = down = false;
    closet = refuge = gesture = null;
    roomNumber = 0;
    placing = true;
    joinDelay = 0;
  }
  const reach = (target, y = 1) => {
    gesture = { id: 'hotel-reach', params: { position: [target.x, y, target.z], mode: 'reach', prop: '' }, until: 1.1 };
  };

  // 仲間の動きを1フレーム分決める。返す値は ai-companion の body.js の intent と say（発言のキー）
  function update(body, order, dt) {
    const view = session();
    const { state: s, rooms, player, playerId } = view;
    const id = body.id;
    const at = body.position;
    const says = [];
    let nextOrder = order;
    const base = { area, hotelHidden: false, hotelHeld: 'F', hotelLight: true, hotelLightDraw: 1, hotelBeam: false };
    const finish = (intent) => {
      if (gesture && (gesture.until -= dt) <= 0) gesture = null;
      return { ...intent, order: nextOrder, say: says, action: { ...base, ...(gesture && { id: gesture.id, params: gesture.params }) } };
    };

    if (runKey !== `${s.seed}:${s.attempt}`) {
      runKey = `${s.seed}:${s.attempt}`;
      reset();
    }
    if (roomNumber !== s.room) {
      roomNumber = s.room;
      roomTime = 0;
      blocked = 0;
      checked.clear();
      refuge = null;
    }
    const entering = phase !== s.phase;
    const previousPhase = phase;
    phase = s.phase;

    // 参加。途中から入れない段階では、入れるようになるまで姿を見せない
    const member = () => s.party.find(([key]) => key === id);
    if (!member()) {
      joined = false;
      joinDelay -= dt;
      if (joinDelay <= 0 && !view.playerBusy && !terminal(s.phase)) {
        joinDelay = 0.5;
        joined = join(id);
        if (joined) placing = true;
      }
      if (!joined) return finish({ visible: false });
    }
    // 襲われたら、次の中間地点で復活するまで姿を消す
    if (isEliminated(s, id) && !terminal(s.phase)) {
      if (!down) says.push('down');
      down = true;
      closet = refuge = null;
      placing = true;
      return finish({ visible: false });
    }
    if (down) says.push('back');
    down = false;
    if (view.playerBusy && placing) return finish({ visible: false });
    if (placing || !rooms.some((room) => contains(room.bounds, at, 0.3))) {
      placing = false;
      return finish({ place: true });
    }
    // プレイヤーが襲われて観戦している間は、復活できる中間地点まで1人で進む
    const lead = isEliminated(s, playerId);
    const frontier = rooms.find((room) => room.number === s.room);
    const kind = frontier.plan.threat;
    const danger = inDanger(s.phase);
    base.hotelFear = s.phase === 'waiting' ? 0.35 : s.phase === 'warning' || s.phase === 'rebound' ? 0.75 : s.phase === 'passing' || isChasePhase(s.phase) ? 1 : 0;
    base.hotelGaze = base.hotelFear ? Math.min(1, 0.45 + base.hotelFear * 0.75) : 0;
    const here = rooms.find((room) => contains(room.bounds, at)) ?? frontier;
    base.hotelBeam = roomUnpowered(s, here.plan, here.number);
    if (entering) {
      if (s.phase === 'warning') says.push(kind === 'hush' ? 'hush' : 'warning');
      if (s.phase === 'rebound') says.push('rebound');
      if (s.phase === 'chase-intro' && s.room === CHASE_START) says.push('chase');
      if (s.phase === 'failed') says.push('failed');
      if (s.phase === 'complete') says.push('complete');
      if (s.phase === 'safe' && ['passing', 'chase'].includes(previousPhase)) {
        says.push('safe');
        if (order === 'hide') nextOrder = 'follow';
      }
    }

    // クローゼットの中と出入り
    const hidden = member()?.[1];
    if (isClosetHidden(hidden)) {
      closet = rooms.find((room) => room.number === closetRoom(hidden))?.closets[closetIndex(hidden)] ?? null;
      if (!closet) return finish({});
      const inside = distance(at, closet.position) < 0.1;
      base.hotelHidden = inside;
      base.hotelLight = false;
      base.hotelHeld = '';
      base.hotelLightDraw = 0;
      const stay = order === 'hide' || danger || s.phase === 'waiting';
      if (inside && !stay && act(id, 'unhide', hidden, closetRoom(hidden))) reach(closet.target);
      return finish({ fixed: { ...closet.position, yaw: closet.yaw } });
    }
    if (closet) {
      if (distance(at, closet.target) > 0.06) return finish({ fixed: { ...closet.target, yaw: closet.yaw } });
      closet = null;
      if (order === 'hide' && !danger) nextOrder = 'follow';
    }
    if (terminal(s.phase)) return finish({ face: player });

    if (isChasePhase(s.phase)) {
      if (s.phase === 'chase-intro' && s.time < 2.5) return finish({ face: player });
      const goal = s.phase === 'chase' ? frontier.exit : frontier.spawn;
      // プレイヤーが出口で待っているのに着けないときは、足止めしないよう隣へ移る
      const late = !lead && s.phase === 'chase' && atExitApproach(frontier.layout, player) && !atExitApproach(frontier.layout, at);
      exitWait = late ? exitWait + dt : 0;
      if (exitWait > 1.2) {
        exitWait = 0;
        return finish({ place: true });
      }
      const crouch = rooms.some((room) => room.colliders.some((c) => c.crouchPass && contains(c, at, 0.8)));
      return finish({ goal, reach: 0.45, run: true, crouch, rescue: !lead });
    }

    if (danger || order === 'hide') {
      if (danger && kind === 'hush' && order !== 'hide') return finish({});
      const occupied = refuge && s.party.some(([, code]) => code === closetCode(refuge.room.number, refuge.closet.index));
      if (occupied || body.blocked) refuge = null;
      chooseDelay -= dt;
      const free = freeClosets(s, rooms);
      if (!refuge && chooseDelay <= 0) {
        chooseDelay = 0.4;
        refuge = chooseCloset(s, reachableClosets(free, at, world()), at, player, playerId);
      }
      if (!refuge) {
        const way = closetDoor(s, free, at);
        if (way) {
          if (distance(at, way.door.target) <= 0.9 && act(id, 'side-open', way.door.index, way.room.number)) {
            reach(way.door.target);
            chooseDelay = 0;
          }
          return finish({ goal: way.door.target, reach: 0.85, run: danger });
        }
        if (!danger) nextOrder = 'follow';
        return finish({ face: player });
      }
      const { target, index } = refuge.closet;
      if (distance(at, target) <= REACH && act(id, 'hide', index, refuge.room.number)) reach(target);
      return finish({ goal: target, reach: REACH, run: danger });
    }
    refuge = null;

    pause = Math.max(0, pause - dt);
    if (pause) return finish({ face: gesture ? { x: gesture.params.position[0], z: gesture.params.position[2] } : player });
    const ready = s.phase === 'safe' && (!frontier.plan.keyPlace || s.key) && finaleReady(s) && objectiveReady(s) && !livingMembers(s).some(([, code]) => code);
    if (order === 'open' && !lead || lead && ready) {
      if (!ready || (body.blocked && !lead)) {
        nextOrder = 'follow';
        says.push(s.phase !== 'safe' ? 'notYet' : frontier.plan.keyPlace && !s.key ? 'noKey' : 'notYet');
        return finish({ face: player });
      }
      if (distance(at, frontier.exit) <= 0.7) {
        if (act(id, 'door', undefined, s.room)) reach(frontier.exit);
        nextOrder = 'follow';
        return finish({});
      }
      return finish({ goal: frontier.exit, reach: 0.6, rescue: !lead });
    }

    // 手伝い。プレイヤーが最前の部屋にいるときだけ行う
    const playerRoom = rooms.find((room) => contains(room.bounds, player));
    if (playerRoom === frontier && s.phase !== 'opening') roomTime += dt;
    const helping = lead || order === 'search' || (order === 'follow' && roomTime > HELP_DELAY);
    const task = helping && (lead || playerRoom === frontier) && ['safe', 'waiting'].includes(s.phase) ? nextTask(s, frontier) : null;
    if (task) {
      const ok = (p) => task.kind !== 'key' && task.kind !== 'side-key' || reachable(frontier, p, task.target, s);
      if (distance(at, task.target) <= 0.9 && ok(at)) {
        reach(task.target, task.kind === 'drawer' ? 0.7 : 1);
        pause = ACT_PAUSE;
        if (act(id, task.kind, task.index, s.room)) {
          if (task.kind === 'key') {
            says.push('found');
            if (order === 'search') nextOrder = 'follow';
          } else if (task.kind === 'side-key') says.push('sideKey');
          else if (task.kind === 'restore-power') says.push('power');
          else if (task.kind === 'circuit') says.push('circuit');
        } else checked.add(`${task.kind}:${task.index}`);
        return finish({ face: task.target });
      }
      // 行けない場所は飛ばす
      blocked = body.blocked ? blocked + dt : 0;
      if (blocked > 1.5) {
        blocked = 0;
        checked.add(`${task.kind}:${task.index}`);
      }
      return finish({ goal: task.target, reach: 0.85, accept: ok });
    }
    if (lead) {
      checked.clear();
      return finish({ goal: frontier.spawn, reach: 0.4 });
    }
    if (order === 'search') {
      nextOrder = 'follow';
      says.push(s.key || !frontier.plan.keyPlace ? 'noNeed' : 'notFound');
    }
    if (order === 'wait') return finish({ face: player });
    const gap = distance(at, player);
    return finish({ goal: player, reach: FOLLOW, run: gap > 3.2, face: player, rescue: !danger });
  }

  // 家具・閉じた扉・壁。しゃがんで通る障害物は、通れるものとして扱う
  function world() {
    const { state, rooms } = session();
    return {
      boxes: () => rooms.flatMap((room) => boxes(room, state)).filter((box) => !box.crouchPass),
      bounds: {
        minX: Math.min(...rooms.map((r) => r.bounds.minX)), maxX: Math.max(...rooms.map((r) => r.bounds.maxX)),
        minZ: Math.min(...rooms.map((r) => r.bounds.minZ)), maxZ: Math.max(...rooms.map((r) => r.bounds.maxZ))
      }
    };
  }

  function nextTask(s, room) {
    const skip = (task) => !task || checked.has(`${task.kind}:${task.index}`);
    if (s.phase === 'safe') {
      const count = s.room === ROOM_COUNT ? FINALE_CIRCUITS : Number(Boolean(room.plan.lever));
      const circuit = room.circuits.find(({ index }) => index < count && !circuitOn(s, index, s.room) && !checked.has(`circuit:${index}`));
      if (circuit) return { kind: 'circuit', index: circuit.index, target: circuit.target };
      const power = room.powerPanel && roomUnpowered(s, room.plan, room.number) && { kind: 'restore-power', target: room.powerPanel.target };
      if (power && !skip(power)) return power;
    }
    const task = searchTask(s, room, checked);
    return skip(task) ? null : task;
  }

  return {
    active: () => {
      const on = Boolean(session());
      if (!on) runKey = '';
      return on;
    },
    paused,
    update,
    // 画面から消すときに party から外す
    leave: (id) => {
      leave(id);
      reset();
    },
    world,
    // 会話モデルに渡す状況。値は言語ファイルのキー
    situation() {
      const { state: s, rooms } = session();
      const room = rooms.find(({ number }) => number === s.room);
      const keys = [inDanger(s.phase) || isChasePhase(s.phase) ? 'hotel.ai.danger' : s.phase === 'waiting' ? 'hotel.ai.uneasy' : s.phase === 'failed' ? 'hotel.ai.failed' : 'hotel.ai.safe'];
      if (room.plan.keyPlace) keys.push(s.key ? 'hotel.ai.hasKey' : 'hotel.ai.needsKey');
      if (!objectiveReady(s)) keys.push('hotel.ai.lever');
      if (hasRoomBit(s.broken, s.room)) keys.push('hotel.ai.dark');
      return [['hotel.ai.room', { number: s.room, count: ROOM_COUNT }], ...keys.map((key) => [key])];
    }
  };
}
