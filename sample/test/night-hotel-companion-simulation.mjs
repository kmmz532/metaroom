// 本物のルール・部屋・当たり判定で、AIの仲間とプレイヤー役を進める模擬。Worker としても動く
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import * as THREE from 'three';
import { createBody } from '../plugins/ai-companion/body.js';
import { allowedActions } from '../plugins/ai-companion/decision.js';
import { closetDoor, createCompanionGame, freeClosets, reachableClosets } from '../plugins/night-hotel/companion-game.js';
import { chasePosition, closetIndex, closetRoom, createRun, firstRoom, isClosetHidden, isEliminated, livingMembers, passageIsOpen, sideOpen, stillness, threatExposes, threatPosition } from '../plugins/night-hotel/game.js';
import { planRoom, roomPositions } from '../rooms/night-hotel/room-plan.js';
import { createHotelRoom, createPalette, disposeHotel } from '../rooms/night-hotel/index.js';
import { clearApproach } from '../plugins/night-hotel/interaction-assist.js';
import { atExitApproach, contains, perimeter, progressZ, worldToLocal } from '../rooms/night-hotel/world-map.js';

// 質感の画像は描かない
const brush = new Proxy({}, { get: (_, name) => (name === 'createImageData' || name === 'getImageData'
  ? (w, h) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) }) : name.toString().startsWith('create') ? () => ({ addColorStop() {} }) : name === 'measureText' ? () => ({ width: 1 }) : () => {}), set: () => true });
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => brush }) };

export const ID = 'ai-companion';
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const boxesOf = (room, s) => [
  ...room.colliders, ...room.closets.map((c) => c.collider), ...(room.bedCollider ? [room.bedCollider] : []),
  ...room.sideDoors.filter((d) => !sideOpen(s, room.number, d.index)).map((d) => d.collider),
  ...(room.turnCollider && !passageIsOpen(s, room.number) ? [room.turnCollider] : []),
  ...perimeter(room.layout, {
    rearOpen: room.number > firstRoom(s.room) && passageIsOpen(s, room.number - 1),
    exitOpen: room.number < s.room && passageIsOpen(s, room.number)
  })
];
const reachable = (room, at, target, s) => clearApproach(at, target, boxesOf(room, s), 0);

export function simulate(seed, start, end, { maxSeconds = 1500, loseAt = null, auto = true, orders = {}, playerStarts = true, probeSoloDecisions = false } = {}) {
  const scene = new THREE.Scene();
  const palette = createPalette();
  const positions = roomPositions(seed);
  const rooms = [];
  const run = createRun(seed, 'local', start);
  const s = run.state;
  const active = () => {
    const list = [];
    for (let n = firstRoom(s.room); n <= s.room; n++)
      list.push((rooms[n] ??= createHotelRoom(scene, palette, n, planRoom(seed, n), positions[n - 1])));
    return list;
  };
  const anchor = { group: new THREE.Group() };
  const make = (id) => createBody({ id, scene, player: anchor, renderer: null, models: [], onStep() {} });
  const companion = make(ID);
  const ghost = make('local');
  const player = anchor.group.position;
  player.set(active().at(-1).spawn.x, 0, active().at(-1).spawn.z);
  const bodies = { [ID]: companion.record.position, local: player };
  const log = { joins: 0, caught: [], keys: 0, said: new Map() };
  const targetOf = (room, kind, index) => ({
    hide: () => room.closets[index]?.target, unhide: () => room.closets[closetIndex(index)].position, key: () => room.keyTarget,
    'side-key': () => room.sideKeyTarget, 'side-open': () => room.sideDoors[index].target, drawer: () => room.drawers[index].target,
    door: () => room.exit, circuit: () => room.circuits[index].target, 'restore-power': () => room.powerPanel.target
  })[kind]();
  const act = (id, kind, index, number) => {
    const room = active().find((r) => r.number === number);
    const at = bodies[id];
    const target = targetOf(room, kind, index);
    if (distance(at, target) > 2.15) return false;
    if (['key', 'side-key'].includes(kind) && !reachable(room, at, target, s)) return false;
    if (kind === 'hide' && (distance(at, target) > 1.15 || !clearApproach(at, target, boxesOf(room, s), 0.2))) return false;
    const ok = run.act(id, kind, index, number);
    if (ok && kind === 'key') log.keys += id === ID;
    return ok;
  };
  const game = createCompanionGame({
    area: 'night-hotel',
    session: () => ({ state: s, rooms: active(), player, playerBusy: false, playerId: 'local' }),
    paused: () => false,
    join: (id) => run.join(id) && ++log.joins > 0,
    leave: (id) => { run.remove(id); },
    act, boxes: boxesOf, reachable
  });
  const caught = (hits) => (hits.length && log.caught.push(...hits.map((m) => `${m.id}@${s.room}`)), hits);
  let order = 'follow';
  let closet = null;
  let choice = null;
  const still = new Map();
  let time = 0;
  const dt = 1 / 20;
  // 復活を確かめる場合は、復活した時点で終える
  for (; time < maxSeconds && !log.revived && s.phase !== 'failed' && s.phase !== 'complete' && s.room <= end; time += dt) {
    const list = active();
    const frontier = list.at(-1);
    // プレイヤー役: 最前の部屋に立ち、危険なら近いクローゼットに隠れ、追跡では出口へ走る。鍵と扉は仲間に任せる
    const self = s.party.find(([id]) => id === 'local');
    const danger = ['warning', 'passing', 'rebound'].includes(s.phase);
    let intent;
    if (s.room === loseAt && !log.lost) {
      self[1] = 1;
      log.lost = true;
    }
    if (log.lost && !log.revived && !isEliminated(s, 'local')) log.revived = s.room;
    if (isEliminated(s, 'local')) intent = {};
    else if (isClosetHidden(self[1])) {
      const inside = list.find((r) => r.number === closetRoom(self[1])).closets[closetIndex(self[1])];
      closet = inside;
      if (s.phase === 'safe') act('local', 'unhide', self[1], closetRoom(self[1]));
      intent = { fixed: { ...inside.position, yaw: 0 } };
    } else if (closet && distance(player, closet.target) > 0.06) intent = { fixed: { ...closet.target, yaw: 0 } };
    else if (s.phase === 'chase-intro' && s.time < 2.5) intent = {};
    else if (s.phase === 'chase') {
      const crouch = list.some((r) => r.colliders.some((c) => c.crouchPass && contains(c, player, 0.8)));
      intent = { goal: frontier.exit, reach: 0.45, run: true, crouch };
    } else if (danger && frontier.plan.threat === 'hush') intent = {};
    else if (danger) {
      const free = freeClosets(s, list);
      if (!choice || !free.some((item) => item.closet === choice.closet))
        choice = reachableClosets(free, player, game.world()).sort((x, y) => distance(player, x.closet.target) - distance(player, y.closet.target))[0] ?? null;
      const way = choice ? null : closetDoor(s, free, player);
      if (choice && distance(player, choice.closet.target) < 0.5) act('local', 'hide', choice.closet.index, choice.room.number);
      if (way && distance(player, way.door.target) < 0.9) act('local', 'side-open', way.door.index, way.room.number);
      intent = choice ? { goal: choice.closet.target, reach: 0.45, run: true } : way ? { goal: way.door.target, reach: 0.85, run: true } : {};
    } else {
      closet = choice = null;
      if(s.room===1 && playerStarts && time>3){
        if(distance(player,frontier.exit)<.7)act('local','door',undefined,1);
        intent={goal:frontier.exit,reach:.5};
      }else intent = { goal: frontier.spawn, reach: 0.4 };
    }
    const world = game.world();
    ghost.record.position.copy(player);
    if (time === 0) ghost.update(0, { place: true }, world);
    ghost.update(dt, intent, world);
    player.copy(ghost.record.position);

    for (const [at, value] of Object.entries(orders)) if (Math.abs(time - at) < dt / 2) order = value;
    const next = game.update(companion.record, order, dt, { auto });
    if (probeSoloDecisions) {
      const request = game.takeDecisionRequest();
      if (request) {
        if (request.facts.solo && !request.facts.danger) {
          const actions = allowedActions(request.facts);
          (log.soloDecisions ??= []).push({ room: request.room, actions, accepted: game.applyDecision(request, 'search') });
        }
        game.finishDecision(request);
      }
    }
    order = next.order;
    for (const key of next.say) log.said.set(key, (log.said.get(key) ?? 0) + 1);
    companion.update(dt, next, world);

    const states = livingMembers(s).map(([id, hidden]) => {
      const at = bodies[id];
      const room = list.find((r) => contains(r.bounds, at));
      const previous = still.get(id);
      const calm = stillness(previous, at, dt);
      const p = { x: at.x, y: 0, z: at.z };
      still.set(id, { ...p, still: calm, anchor: calm > 0 ? previous.anchor : p });
      const slot = isClosetHidden(hidden) && list.find((r) => r.number === closetRoom(hidden))?.closets[closetIndex(hidden)];
      const covered = Boolean(slot && distance(at, slot.position) < 0.42 && (id === 'local' || next.action.hotelHidden));
      return { id, hidden: covered, at, still: calm, room: room?.number, progress: room ? progressZ(room.layout, at) : null };
    });
    const entered = (at, margin) => contains(frontier.bounds, at) && worldToLocal(frontier.layout, at).z <= frontier.layout.depth / 2 - margin;
    run.tick(dt, {
      ready: states.some(({ at }) => entered(at, 0.6)),
      chaseReady: states.every(({ at }) => entered(at, 0.45)),
      chaseExit: states.every(({ at }) => contains(frontier.bounds, at) && atExitApproach(frontier.layout, at)),
      chaseCaught: (state) => caught(states.filter(({ progress }) => progress !== null && progress >= chasePosition(positions, state.time) - 0.9)),
      exposed: (state, before, after) => caught(states.filter((m) => m.progress !== null &&
        threatExposes(frontier.plan.threat, { ...m, at: { ...m.at, z: m.progress } }, threatPosition(state, positions, before), threatPosition(state, positions, after))))
    });
    run.updateClosetPressure(dt);
  }
  disposeHotel(rooms.filter(Boolean).map((r) => r.group), palette);
  return { s, log, time };
}

// 模擬は互いに独立しているため、別のスレッドで同時に進める
export function simulateInWorker(...args) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { simulate: args } });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => reject(new Error(`simulation ended without a result (exit ${code})`)));
  });
}
if (!isMainThread && workerData?.simulate) parentPort.postMessage(simulate(...workerData.simulate));
