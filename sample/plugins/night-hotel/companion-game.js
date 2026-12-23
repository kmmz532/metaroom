import { perceivedPhase, junctionBacktrack } from './game.js';
import { beamAim, createEquipment } from './item-draw.js';
import { createStamina } from './api/index.js';
// AIの仲間（ai-companion プラグイン）が、ホテルでどう動くかを決める。
// 仲間は party の1人として扱い、鍵を取る・隠れるなどは、参加者と同じ検査（hostAct）を通す。
// 部屋の配置は知っていても、鍵は引き出しや部屋を順に開けて見つかったものだけを取る
import { difficultyOf, circuitOn, closetCode, closetIndex, closetRoom, FINALE_CIRCUITS, finaleReady, firstRoom, hasRoomBit, isChasePhase, isClosetHidden, isEliminated, keyAccessible, livingMembers, objectiveReady, openedDrawers, roomUnpowered, sideKeyTaken, sideOpen, sideUnlocked, CHASE_CROUCH_SPEED } from './game.js';
import { CHASE_START, ROOM_COUNT } from '../../rooms/night-hotel/room-plan.js';
import { motionDelay } from './interaction-motion.js';
import { createMemory } from '../ai-companion/memory.js';
import { allowedActions } from '../ai-companion/decision.js';
import { decisionContextRejection } from '../ai-companion/decision-policy.js';
import { findPath } from '../ai-companion/path.js';
import { atExitApproach, contains } from '../../rooms/night-hotel/world-map.js';
import { chooseHotelFriend } from './companion-target.js';

export function keyVisible(at, heading, target, { dark = false, beam = false } = {}) {
  const dx = target.x-at.x, dz = target.z-at.z;
  const d = Math.hypot(dx,dz);
  if (d < .25) return true;
  const facing = (dx*Math.sin(heading || 0)+dz*Math.cos(heading || 0))/d;
  return (d <= (dark ? 1.1 : 4) && facing >= Math.cos(Math.PI/3)) ||
    (beam && d <= 6 && facing >= Math.cos(Math.PI/7));
}
// Approximate sound transmission through horizontal collision geometry.
export function audibleThreat(at, source, obstacles, range) {
  const dx = source.x - at.x, dz = source.z - at.z;
  const length = Math.hypot(dx, dz);
  if (length > range) return false;
  let attenuation = 1;
  for (const b of obstacles) {
    let lo = .05, hi = .95;
    for (const [origin, delta, min, max] of [[at.x, dx, b.minX, b.maxX], [at.z, dz, b.minZ, b.maxZ]]) {
      if (Math.abs(delta) < 1e-6) {
        if (origin < min || origin > max) { lo = 1; hi = 0; }
      } else {
        const a = (min-origin)/delta, z = (max-origin)/delta;
        lo = Math.max(lo, Math.min(a,z)); hi = Math.min(hi, Math.max(a,z));
      }
    }
    if (lo < hi) attenuation *= .78;
  }
  return length <= range * attenuation;
}
const FOLLOW = 1.7;
const REACH = 0.45;
const HELP_DELAY = 10; // 指示がないとき、プレイヤーが自分で探せるよう手伝い始めるまで待つ秒数
const ACT_PAUSE = 1.2;
const SHUTTER_SECONDS = 0.3; // クローゼットの扉が開くのを待ってから出入りする
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const terminal = (phase) => phase === 'failed' || phase === 'complete';
const HARD_SILENT_CUES = new Set(['warning', 'hush', 'rebound', 'chase', 'safe']);
const inDanger = (phase) => ['warning', 'passing', 'rebound'].includes(phase);

// 空いているクローゼット
export function freeClosets(s, rooms) {
  const taken = new Set(s.party.map(([, hidden]) => hidden));
  return rooms.filter((room) => room.number >= Math.max(s.start, firstRoom(s.room)))
    .flatMap((room) => room.closets.map((closet) => ({ room, closet })))
    .filter(({ room, closet }) => !taken.has(closetCode(room.number, closet.index)));
}
// そのうち、at から歩いて行けるもの。近い順に enough 件見つけたら、残りは調べない
export function reachableClosets(list, at, world, enough = list.length) {
  const found = new Set();
  findPath(at, at, { ...world, boxes: world.boxes(), done: (p) => {
    for (const item of list) if (distance(p, item.closet.target) <= REACH) found.add(item);
    return found.size >= Math.min(enough, list.length);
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

export function createCompanionGame({ room, session, paused, join, leave, act, motion, exhausted, boxes, reachable }) {
  const stamina = createStamina();
  const equipment = createEquipment();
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
  let doing = null; // 手を伸ばしている途中の操作。手が届いた時点で実行する
  let placing = true;
  const checked = new Set();
  const discovered = new Set();
  let surveyWait = 0;
  let decision = null;
  let refugeDecision = null;
  let decisionRequest = null;
  let decisionSerial = 0;
  let decisionCooldown = 0;
  let dangerObserved = false;
  let decisionPending = false;
  let decisionControl = null;
  let decisionEvent = true;
  const actionMemory = createMemory();
  function rememberAction(action,result){actionMemory.remember(roomNumber,action,result);}
  const surveyedPoints = new Set();
  const visitedPoints = new Set();
  const unreachablePoints = new Set();
  let surveyTarget = null;
  const observedDoors = new Set();
  const knownClosets = new Set();
  let heardThreat = false;

  function finishRefugeDecision(status) {
    refugeDecision?.reportOutcome?.({ status, action: refugeDecision.action });
    refugeDecision = null;
  }

  function discardShelterDecision(status) {
    if (decision?.facts.danger) decision.reportOutcome?.({ status, action: decision.action });
    decision = null;
  }

  function reset() {
    discardShelterDecision('run-reset');
    finishRefugeDecision('run-reset');
    actionMemory.clear();
    stamina.reset();
    equipment.reset();
    knownClosets.clear();
    heardThreat = false;
    dangerObserved = false;
    joined = down = false;
    closet = refuge = gesture = doing = null;
    roomNumber = 0;
    placing = true;
    joinDelay = 0;
  }
  const reach = (target, kind, index, room, at) => {
    const params = motion?.(kind, index, room, at) ?? { position: [target.x, 1, target.z], mode: 'reach', prop: '' };
    gesture = { id: 'hotel-reach', params, until: 1.1 };
  };
  const shuttersOpening = () => gesture && gesture.until > 1.1 - SHUTTER_SECONDS;
  const begin = (task, room, at) => {
    reach(task.target, task.kind, task.index, room, at);
    doing = { ...task, room, time: motionDelay(gesture.params.mode) };
  };

  // 仲間の動きを1フレーム分決める。auto は、指示がなくても次の部屋への扉を開けるか。
  // 返す値は ai-companion の body.js の intent と say（発言のキー）
  // people は活動順の候補。同じ部屋ではその順序、異なる部屋では進行度を優先する
  function update(body, order, dt, { auto = false, people = [] } = {}) {
    const view = session();
    const { state: s, rooms } = view;
    const living = new Set(livingMembers(s).map(([member]) => member));
    const friend = chooseHotelFriend(people, living, position => rooms.find(room => contains(room.bounds, position))?.number);
    const player = friend?.position ?? view.player;
    const playerId = friend?.id ?? view.playerId;
    const id = body.id;
    const lead = isEliminated(s, playerId) || ![...living].some(member => member !== id);
    decisionControl = { id, auto, order, solo: lead };
    const at = body.position;
    const says = [];
    let nextOrder = order;
    const base = { room, hotelHidden: false, hotelHeld: '', hotelBeam: false }; // hotelHeld は持ちたい物、hotelBeam は点けたいか
    const finish = (intent) => {
      if (difficultyOf(s) === 'hard') {
        const moving = intent.goal && distance(at, intent.goal) > (intent.reach ?? .45);
        if (moving && !intent.crouch && !stamina.exhausted) intent = { ...intent, moveSpeed: stamina.speed(dt, intent.run), rescue: false };
        if (stamina.takeExhaustion()) exhausted?.(at);
        if (stamina.exhausted > 0 && !intent.fixed && !base.hotelHidden && intent.visible !== false) {
          intent = { ...intent, goal: null, run: false, rescue: false, moveSpeed: 0 };
          base.hotelExhausted = true;
          Object.assign(base, stamina.action);
          gesture = null;
          doing = null;
        }
        stamina.tick(dt, (body.seated ?? 0) >= .95);
      }
      if (gesture && (gesture.until -= dt) <= 0) gesture = null;
      const action = { ...base, ...(gesture && { id: gesture.id, params: gesture.params }) };
      // プレイヤーと同じく、隠れている間と動作の間は道具をしまう
      const away = base.hotelHidden || intent.visible === false;
      equipment.update(base.hotelHeld, !away && !action.id, dt);
      const point = gesture?.params?.position;
      const lookTarget = Array.isArray(point) && point.length === 3 ? { x: point[0], y: point[1], z: point[2] } : null;
      return { ...intent, ...(lookTarget && { lookTarget }), ...(friend && { friend }), order: nextOrder, say: difficultyOf(s) === 'hard' ? says.filter(key => !HARD_SILENT_CUES.has(key)) : says,
        glance: !base.hotelHidden && !action.id && !intent.lookTarget,
        // ほかの合図に反応できない間
        busy: base.hotelHidden || Boolean(action.id) || base.hotelFear > 0,
        present: (shown, { heading, expressive }) => {
          // 怖がる視線と震えも表情に含める
          if (!expressive) shown.hotelFear = shown.hotelGaze = 0;
          if (shown.hotelBeam) Object.assign(shown, beamAim(heading + shown.look[0], shown.look[1]));
        },
        action: { ...action, ...equipment.action(base.hotelBeam, !away && gesture?.params.mode === 'unlock' ? gesture.params.prop : '') } };
    };

    if (runKey !== `${s.seed}:${s.attempt}:${difficultyOf(s)}`) {
      runKey = `${s.seed}:${s.attempt}:${difficultyOf(s)}`;
      reset();
    }
    if (roomNumber !== s.room) {
      roomNumber = s.room;
      roomTime = 0;
      blocked = 0;
      checked.clear();
      discovered.clear(); surveyWait = 0;
      discardShelterDecision('room-changed');finishRefugeDecision('room-changed');
      decisionRequest=null;decisionPending=false;decisionEvent=true;decisionCooldown=0;decisionSerial++;
      surveyedPoints.clear();visitedPoints.clear();unreachablePoints.clear();observedDoors.clear();surveyTarget=null;
      refuge = doing = null;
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
      if (decision?.facts.danger) discardShelterDecision('eliminated');
      finishRefugeDecision('eliminated');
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
    const frontier = rooms.find((room) => room.number === s.room);
    const kind = frontier.plan.threat;
    const hard = difficultyOf(s) === 'hard';
    const here = rooms.find(room => contains(room.bounds, at)) ?? frontier;
    const dark = roomUnpowered(s, here.plan, here.number);
    if (hard) {
      for (const room of rooms) for (const item of room.closets) {
        if (keyVisible(at, body.heading, item.target, { dark, beam: dark }) && reachable(room, at, item.target, s)) knownClosets.add(closetCode(room.number, item.index));
      }
      if (!['warning','passing'].includes(s.phase)) heardThreat = false;
      else if (audibleThreat(at, frontier.entrance, world().boxes(), s.phase === 'passing' ? 14 : 8)) heardThreat = true;
    }
    const danger = hard ? heardThreat : inDanger(s.phase);
    if(hard && danger!==dangerObserved){
      dangerObserved=danger;
      discardShelterDecision('danger-changed');finishRefugeDecision('danger-changed');
      decisionRequest=null;decisionPending=false;decisionSerial++;decisionCooldown=0;
      if(danger && auto && s.room>1){
        const shelters=freeClosets(s,rooms).filter(({room,closet})=>knownClosets.has(closetCode(room.number,closet.index))).map(({room,closet})=>({id:closetCode(room.number,closet.index),distance:Math.round(distance(at,closet.target)*10)/10}));
        if (shelters.length) decisionRequest={id:++decisionSerial,room:s.room,run:runKey,createdAt:performance.now(),facts:{danger:true,room:s.room,solo:lead,stamina:Math.round(stamina.value),shelters}};
      }
    }
    base.hotelFear = perceivedPhase(s) === 'waiting' ? 0.35 : s.phase === 'warning' || perceivedPhase(s) === 'rebound' ? 0.75 : s.phase === 'passing' || isChasePhase(s.phase) ? 1 : 0;
    if (hard && !danger && !isChasePhase(s.phase)) base.hotelFear = 0;
    base.hotelGaze = base.hotelFear ? Math.min(1, 0.45 + base.hotelFear * 0.75) : 0;
    const needsLight = roomUnpowered(s, here.plan, here.number) && !terminal(s.phase);
    if (needsLight) Object.assign(base, { hotelHeld: 'F', hotelBeam: true });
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
      if (decision?.facts.danger) discardShelterDecision('already-hidden');
      closet = rooms.find((room) => room.number === closetRoom(hidden))?.closets[closetIndex(hidden)] ?? null;
      if (!closet) return finish({});
      const inside = distance(at, closet.position) < 0.1;
      base.hotelHidden = inside;
      base.hotelHeld = '';
      base.hotelBeam = false;
      const stay = order === 'hide' || danger || (!hard && s.phase === 'waiting');
      if (inside && !stay && act(id, 'unhide', hidden, closetRoom(hidden))) reach(closet.target, 'hide', closet.index, closetRoom(hidden), at);
      if (!inside && shuttersOpening()) return finish({ face: closet.position });
      return finish({ fixed: { ...closet.position, yaw: closet.yaw } });
    }
    if (closet) {
      if (shuttersOpening()) return finish({ fixed: { ...closet.position, yaw: closet.yaw } });
      if (distance(at, closet.target) > 0.06) return finish({ fixed: { ...closet.target, yaw: closet.yaw } });
      closet = null;
      if (order === 'hide' && !danger) nextOrder = 'follow';
    }
    if (terminal(s.phase)) {
      if (decision?.facts.danger) discardShelterDecision('run-ended');
      finishRefugeDecision('run-ended');
      return finish({ face: player });
    }

    if (isChasePhase(s.phase)) {
      if (s.phase === 'chase-intro' && s.time < 2.5) return finish({ face: player });
      const goal = s.phase === 'chase' ? frontier.exit : frontier.spawn;
      // Normal permits a catch-up assist; Hard requires reaching the exit on foot.
      const late = !lead && s.phase === 'chase' && atExitApproach(frontier.layout, player) && !atExitApproach(frontier.layout, at);
      exitWait = late ? exitWait + dt : 0;
      if (exitWait > 1.2 && difficultyOf(s) !== 'hard') {
        exitWait = 0;
        return finish({ place: true });
      }
      const crouch = rooms.some((room) => room.colliders.some((c) => c.crouchPass && contains(c, at, 0.8)));
      return finish({ goal, reach: 0.45, run: true, crouch, ...(crouch && s.phase === 'chase' && { moveSpeed: CHASE_CROUCH_SPEED }), rescue: !lead });
    }

    if (danger || order === 'hide') {
      doing = null;
      if (danger && kind === 'hush' && order !== 'hide') {
        if (decision?.facts.danger) discardShelterDecision('rule-stay-still');
        finishRefugeDecision('rule-stay-still');
        return finish({});
      }
      const occupied = refuge && s.party.some(([, code]) => code === closetCode(refuge.room.number, refuge.closet.index));
      if (occupied || body.blocked) {
        finishRefugeDecision(occupied ? 'target-occupied' : 'movement-blocked');
        refuge = null;
      }
      if(hard && danger && decision?.room===s.room && /^hide-\d+$/.test(decision.action)){
        const code=Number(decision.action.slice(5));
        const preferred=freeClosets(s,rooms).find(({room,closet})=>closetCode(room.number,closet.index)===code && knownClosets.has(code));
        if(preferred && !body.blocked && distance(at,preferred.closet.target)<(refuge?distance(at,refuge.closet.target)+.5:Infinity)) {
          const matched = refuge?.closet === preferred.closet && refuge?.room === preferred.room;
          finishRefugeDecision('superseded');
          refuge=preferred;
          refugeDecision=decision;
          decision.reportOutcome?.({status:matched?'rule-target-matched':'target-adopted',action:decision.action,target:code});
        } else {
          const target = refuge ? closetCode(refuge.room.number,refuge.closet.index) : null;
          decision.reportOutcome?.({status:!preferred?'target-unavailable':body.blocked?'movement-blocked':'rule-target-retained',action:decision.action,target});
        }
        decision=null;
      }
      chooseDelay -= dt;
      const free = freeClosets(s, rooms).filter(({room, closet}) => !hard || knownClosets.has(closetCode(room.number, closet.index)));
      if (!refuge && chooseDelay <= 0) {
        chooseDelay = 0.4;
        const candidates = hard ? free : reachableClosets(free, at, world(), 2);
        if (hard) {
          // Estimate travel time from known refuges; do not use the encounter countdown.
          const speed = stamina.spent ? 2.15 : stamina.value > 50 ? 4.2 : 3;
          const map = world();
          const geometry = { ...map, boxes: map.boxes() };
          // Bound the number of A* searches per decision; try nearby known refuges first.
          const ranked = [...candidates].sort((a,b) => distance(at,a.closet.target)-distance(at,b.closet.target)).slice(0, 4);
          let best = Infinity;
          for (const item of ranked) {
            const target = item.closet.target;
            const path = findPath(at, target, { ...geometry, done: p => distance(p,target) <= REACH });
            if (!path) continue;
            const length = path.reduce((sum,p,i) => sum + (i ? distance(path[i-1],p) : 0), 0);
            const cost = length / speed + (distance(player,target) < 1.5 ? 1.5 : 0);
            if (cost < best) { best = cost; refuge = item; }
          }
        } else refuge = chooseCloset(s, candidates, at, player, playerId);
      }
      if (!refuge) {
        const way = closetDoor(s, free, at);
        if (way) {
          if (distance(at, way.door.target) <= 0.9 && act(id, 'side-open', way.door.index, way.room.number)) {
            reach(way.door.target, 'side-open', way.door.index, way.room.number, at);
            chooseDelay = 0;
          }
          return finish({ goal: way.door.target, reach: 0.85, run: danger });
        }
        if (!danger) nextOrder = 'follow';
        if (hard && danger) return finish({ goal: player, reach: FOLLOW, run: true, face: player });
        return finish({ face: player });
      }
      const { target, index } = refuge.closet;
      if (distance(at, target) <= REACH && act(id, 'hide', index, refuge.room.number)) {
        reach(target, 'hide', index, refuge.room.number, at);
        finishRefugeDecision('hide-action-accepted');
      }
      return finish({ goal: target, reach: REACH, run: danger });
    }
    finishRefugeDecision('hiding-ended');
    refuge = null;

    if (doing) {
      doing.time -= dt;
      if (doing.time <= 0) {
        const { kind: done, index, room } = doing;
        doing = null;
        const result = act(id, done, index, room, gesture?.params.mode);
        decisionEvent=true;
        rememberAction(done,result==='fright'?'fright':result?'success':'failed');
        if (result === 'fright') stamina.fright();
        if (!result) checked.add(`${done}:${index}`);
        else if (done === 'key') {
          says.push('found');
          if (order === 'search') nextOrder = 'follow';
        } else if (done === 'side-key') says.push('sideKey');
        else if (done === 'restore-power') says.push('power');
        else if (done === 'circuit') says.push('circuit');
      }
      return finish({ face: gesture ? { x: gesture.params.position[0], z: gesture.params.position[2] } : null });
    }
    pause = Math.max(0, pause - dt);
    if (pause) return finish({ face: gesture ? { x: gesture.params.position[0], z: gesture.params.position[2] } : player });
    const ready = (s.phase === 'safe' || difficultyOf(s) === 'hard' && s.phase === 'rebound') && (!frontier.plan.keyPlace || s.key) && finaleReady(s) && objectiveReady(s) && !livingMembers(s).some(([, code]) => code);
    const playerRoom = rooms.find((room) => contains(room.bounds, player));
    if ((lead ? here === frontier : playerRoom === frontier) && s.phase !== 'opening') roomTime += dt;
    if(s.room===1){
      if(order==='open'||order==='search')nextOrder='follow';
      if(order==='wait')return finish({face:player});
      return finish({goal:player,reach:FOLLOW,run:distance(at,player)>3.2,face:player});
    }
    const helping = auto && order === 'follow' && roomTime > HELP_DELAY && playerRoom === frontier;
    const opening = auto && helping && ready && !checked.has('door:undefined');
    if (order === 'open' && !lead || (lead || opening) && ready) {
      if (opening && body.blocked) {
        checked.add('door:undefined');
        return finish({ face: player });
      }
      if (!ready || (body.blocked && !lead)) {
        nextOrder = 'follow';
        says.push((s.phase !== 'safe' && !(difficultyOf(s) === 'hard' && s.phase === 'rebound')) ? 'notYet' : frontier.plan.keyPlace && !s.key ? 'noKey' : 'notYet');
        return finish({ face: player });
      }
      if (distance(at, frontier.exit) <= 0.7) {
        begin({ kind: 'door', target: frontier.exit }, s.room, at);
        nextOrder = 'follow';
        return finish({});
      }
      return finish({ goal: frontier.exit, reach: 0.6, rescue: !lead });
    }

    // 探索。プレイヤーが最前の部屋にいるときだけ行う
    if(here===frontier){
      for(const door of frontier.sideDoors) if(keyVisible(at,body.heading,door.target,{dark,beam:base.hotelBeam}) && reachable(frontier,at,door.target,s)) {if(!observedDoors.has(door.index))decisionEvent=true;observedDoors.add(door.index);}
    }
    decisionCooldown = Math.max(0, decisionCooldown - dt);
    // Let inference start while rule-based following is still running. A lone AI has no follow target.
    const canDecide = auto && order === 'follow' && !ready && ['safe', 'waiting', ...(hard ? ['rebound'] : [])].includes(s.phase) && here === frontier && (lead || playerRoom === frontier && roomTime >= 2);
    if (canDecide && !decisionPending && !decisionRequest && (!decisionCooldown || decisionEvent && decisionCooldown<=9)) {
      decisionRequest = { id: ++decisionSerial, room: s.room, run: runKey, createdAt:performance.now(), facts: { goal: lead ? 'advance safely alone' : 'advance safely with companion', solo: lead, previousDecision:decision?.action??null, recentResults:actionMemory.recall(roomNumber).current,previousRoomResults:actionMemory.recall(roomNumber).previous, unreachablePoints:unreachablePoints.size, room: junctionBacktrack(s) ? null : s.room, keyFound: s.key, stamina: Math.round(stamina.value), distanceToFriend: lead ? null : Math.round(distance(at,player)), doors: frontier.sideDoors.filter(d=>observedDoors.has(d.index)).map(d=>({id:String.fromCharCode(65+d.index),open:sideOpen(s,s.room,d.index),distance:Math.round(distance(at,d.target)*10)/10,visited:[...visitedPoints].some(p=>p.startsWith(`door:${d.index}:`))})), exploredPoints: visitedPoints.size, visibleKey: discovered.has('key') } };
      decisionCooldown = 12;
      decisionEvent=false;
    }
    if (decision && !decision.facts.danger && Boolean(decision.facts.solo) !== lead) {
      decision.reportOutcome?.({status:'companion-changed',action:decision.action});
      decision=null;decisionEvent=true;decisionCooldown=0;
    }
    let chosen = decision?.room === s.room && decision.run === runKey ? decision.action : null;
    // Finish transient intentions instead of following or resting indefinitely.
    if ((chosen === 'rest' && stamina.value >= 80) || (chosen === 'follow' && distance(at,player) <= 2)) {
      rememberAction(chosen,'completed');
      decision=null;chosen=null;decisionEvent=true;decisionCooldown=0;
    }
    const modelHelping = canDecide && (chosen === 'search' || chosen?.startsWith('inspect-'));
    const searching = order === 'search' || (lead || playerRoom === frontier && (helping || modelHelping)) && chosen !== 'follow' && !(chosen === 'rest' && stamina.value < 80);
    if (chosen === 'rest' && stamina.value < 80 && (lead || distance(at,player)<4) && order==='follow') return finish(lead ? {} : {face:player});
    const task = searching && ['safe', 'waiting', ...(hard ? ['rebound'] : [])].includes(s.phase) ? nextTask(s, frontier, body, base.hotelBeam) : null;
    if (task?.kind === 'survey') {
      if(surveyTarget!==task.pointId){surveyTarget=task.pointId;surveyWait=0;}
      if(body.blocked && distance(at,task.target)>=.6){
        unreachablePoints.add(task.pointId);rememberAction('survey','blocked');decisionEvent=true;surveyWait=0;
        return finish({face:task.target});
      }
      if (distance(at, task.target) < .6) {
        surveyWait += dt;
        if (surveyWait >= 1.2) { surveyedPoints.add(task.pointId); visitedPoints.add(task.pointId); rememberAction('survey','success'); decisionEvent=true; surveyWait = 0; }
        const heading=body.heading||0;
        const offset=.65*Math.sin(Math.PI*(Math.min(surveyWait,1.2)/1.2*2-1));
        return finish({lookTarget:{x:at.x+Math.sin(heading+offset)*3,y:(at.y??0)+1.4,z:at.z+Math.cos(heading+offset)*3}});
      }
      return finish({ goal: task.target, reach: .5 });
    }
    if (task) {
      const ok = (p) => task.kind !== 'key' && task.kind !== 'side-key' || reachable(frontier, p, task.target, s);
      if (distance(at, task.target) <= 0.9 && ok(at)) {
        begin(task, s.room, at);
        pause = ACT_PAUSE;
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
    if (gap < FOLLOW && hard) return finish({lookTarget:{x:player.x,y:(player.y??0)+1.4,z:player.z}});
    return finish({ goal: player, reach: FOLLOW, run: gap > 3.2, face: player, rescue: !danger && !hard });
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

  function nextTask(s, room, body, beam) {
    const skip = (task) => !task || checked.has(`${task.kind}:${task.index}`);
    if (s.phase === 'safe') {
      const count = s.room === ROOM_COUNT ? FINALE_CIRCUITS : Number(Boolean(room.plan.lever));
      const circuit = room.circuits.find(({ index }) => index < count && !circuitOn(s, index, s.room) && !checked.has(`circuit:${index}`));
      if (circuit) return { kind: 'circuit', index: circuit.index, target: circuit.target };
      const power = room.powerPanel && roomUnpowered(s, room.plan, room.number) && { kind: 'restore-power', target: room.powerPanel.target };
      if (power && !skip(power)) return power;
    }
    if (difficultyOf(s) === 'hard' && !s.key && room.plan.keyPlace) {
      const dark = roomUnpowered(s, room.plan, room.number);
      const visible = target => target && keyVisible(body.position, body.heading, target, { dark, beam }) && reachable(room, body.position, target, s);
      const plan = room.plan;
      if (keyAccessible(s, plan, room.number) && visible(room.keyTarget)) discovered.add('key');
      if (plan.keyPlace === 'side' && sideOpen(s, room.number, plan.sideKeyRoom) && visible(room.sideKeyTarget)) discovered.add('side-key');
      if (discovered.has('key') && keyAccessible(s, plan, room.number) && !checked.has('key:undefined')) return { kind: 'key', target: room.keyTarget };
      if (discovered.has('side-key') && !sideKeyTaken(s, room.number) && !sideUnlocked(s, room.number) && !checked.has('side-key:undefined')) return { kind: 'side-key', target: room.sideKeyTarget };
      const drawer = room.drawers.find(({index}) => !(openedDrawers(s, room.number) & (1 << index)) && !checked.has(`drawer:${index}`));
      if (drawer) return { kind: 'drawer', index: drawer.index, target: drawer.target };
      const preferred = decision?.room===room.number && /^inspect-[a-f]$/.test(decision.action) ? decision.action.charCodeAt(8)-97 : -1;
      const orderedDoors = [...room.sideDoors].sort((a,b)=>Number(b.index===preferred)-Number(a.index===preferred));
      const door = orderedDoors.find(({index}) => !sideOpen(s, room.number, index) && !checked.has(`side-open:${index}`) && (index !== plan.sideLocked || sideUnlocked(s, room.number) || sideKeyTaken(s, room.number)));
      if (door) return { kind: 'side-open', index: door.index, target: door.target };
      const b = room.bounds;
      const points = [...orderedDoors.filter(d=>sideOpen(s,room.number,d.index)).flatMap(d=>{
        const at=d.target;
        const sign=Math.sign(at.x-room.spawn.x)||d.side;
        return [1.05,1.85].flatMap(depth=>[0,-.55,.55].map(offset=>({x:at.x+sign*depth,z:at.z+offset,id:`door:${d.index}:${depth}:${offset}`})));
      }), room.spawn, ...[.2,.5,.8].flatMap(x=>[.2,.5,.8].map(z=>({x:b.minX+(b.maxX-b.minX)*x,z:b.minZ+(b.maxZ-b.minZ)*z})))];
      const candidates=points.map(p=>({...p,id:p.id??`floor:${p.x}:${p.z}`}));
      const available=candidates.filter(p=>!unreachablePoints.has(p.id));
      if(!available.length){unreachablePoints.clear();return null;}
      if(available.every(p=>surveyedPoints.has(p.id))) {surveyedPoints.clear();unreachablePoints.clear();}
      const target=available.find(p=>!surveyedPoints.has(p.id));
      return { kind: 'survey', target, pointId:target.id };
    }
    const task = searchTask(s, room, checked);
    return skip(task) ? null : task;
  }

  function decisionInvalidReason(request, queued = false) {
    const s = session()?.state;
    if (!s || !decisionControl) return 'game-ended';
    const member = s.party.find(([id]) => id === decisionControl.id);
    return decisionContextRejection(request, {
      ...decisionControl,
      run: runKey, room: s.room, revision: decisionSerial,
      terminal: terminal(s.phase), down: !member || isEliminated(s, decisionControl.id),
      hidden: isClosetHidden(member?.[1]),
      chase: isChasePhase(s.phase),
      danger: difficultyOf(s) === 'hard' ? dangerObserved : inDanger(s.phase),
      opening: s.phase === 'opening' || doing?.kind === 'door',
      keyFound: s.key
    }, performance.now(), queued);
  }

  return {
    active: () => {
      const on = Boolean(session());
      if (!on) runKey = '';
      return on;
    },
    paused,
    takeDecisionRequest(){
      const request=decisionRequest;
      decisionRequest=null;
      if (!request) return null;
      if (decisionInvalidReason(request, true)) { decisionCooldown=0; decisionEvent=true; return null; }
      decisionPending=true;
      return request;
    },
    decisionInvalidReason,
    finishDecision(request){if(request?.id===decisionSerial)decisionPending=false;},
    applyDecision(request,action,reportOutcome){
      if (decisionInvalidReason(request) || !allowedActions(request.facts).includes(action)) return false;
      decision={...request,action,reportOutcome};
      return true;
    },
    progress(id){
      const view=session();if(!view)return null;
      const s=view.state,room=view.rooms.find(r=>r.number===s.room);
      return {room:s.room,phase:s.phase,danger:inDanger(s.phase)||isChasePhase(s.phase),terminal:terminal(s.phase),down:isEliminated(s,id),hidden:Boolean(s.party.find(([member])=>member===id)?.[1]>1),busy:Boolean(doing||gesture),ready:Boolean(room&&(!room.plan.keyPlace||s.key)&&objectiveReady(s)&&finaleReady(s))};
    },
    calm: () => session()?.state.phase === 'safe',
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
      const keys = [inDanger(s.phase) || isChasePhase(s.phase) ? 'hotel.ai.danger' : perceivedPhase(s) === 'waiting' ? 'hotel.ai.uneasy' : s.phase === 'failed' ? 'hotel.ai.failed' : 'hotel.ai.safe'];
      if (room.plan.keyPlace) keys.push(s.key ? 'hotel.ai.hasKey' : 'hotel.ai.needsKey');
      if (!objectiveReady(s)) keys.push('hotel.ai.lever');
      if (hasRoomBit(s.broken, s.room)) keys.push('hotel.ai.dark');
      return [['hotel.ai.room', { number: junctionBacktrack(s) ? '---' : s.room, count: ROOM_COUNT }], ...keys.map((key) => [key])];
    }
  };
}
