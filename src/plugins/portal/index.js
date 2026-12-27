// 出入口（ポータル）のプラグイン。プレイヤーがいる部屋を管理し、出入口を通って別の部屋へ移る動きを行う。
// ドアの開け閉めなどの演出は、出入口ごとに prepare（通る前）と finish（通った後）で利用する側が行う。
//
// options
//   portals: 出入口の配列（後から add でも追加できる）。各要素は次のとおり
//     id: 一意の名前 / rooms: [部屋, 部屋] この出入口がつなぐ2つの部屋
//     anchor: 近づく位置。[x, y, z]・{ x, y?, z }・three.js のオブジェクト（ドアノブなど）/ reach: 使える距離（既定 0.62 m）
//     name・verb: 操作の案内の文言（文字列か、今いる部屋の id を受け取って文字列を返す関数）
//     destination(from): 通り抜けた先の位置 { x, z }。from は出発した部屋
//     destinationRef(from): 省略可。Destination { worldId, roomId, spawnId }。options.destinations
//       （createDestinationRegistry）で解決し、到着位置・向きは登録側が決める。解決できなければ
//       その場に留まり portal:failed { id, from, to, code } を通知する（destination より優先）
//     waypoint(from, position, destination): 省略可。次に向かう位置 { x, z }（既定は destination）。
//       開口部へ斜めに寄るなど、まっすぐ歩けない場合に指定する
//     canUse(): 省略可。そのときに使えるか
//     approachRange: 操作を案内する距離（既定 2.5 m）
//     prepare(dt, info): 省略可。通る前の動き（向きを変える・ドアを開けるなど）。終わったら true を返す
//     finish(dt, info): 省略可。通った後の動き（ドアを閉めるなど）。終わったら true を返す
//     teleport: true にすると、歩かずに destination へすぐ移る（離れた場所へつなぐポータルなど）
//     facing(from): 省略可。teleport で移った後に向く方向（ラジアン）
//     auto: true にすると、reach の中に入っただけで使う（操作の案内を出さない）
//       info は { portal, from, to }
//   room: 省略可。最初にいる部屋（省略すると、最初に登録した部屋）
// 次の4つはプレイヤーとの接続で、プラグインとして使う場合は createPlayer のもの（context.player）が既定になる
//   player: { group } / view: { firstPerson(), yaw(), setYaw(yaw) } 一人称視点では、カメラの向きを保ったまま歩く
//   posture: { isProne(), isJumping(), isSitting() } 伏せている・跳んでいる・座っている間は使えない
//   canUse(): 省略可。すべての出入口に共通の条件
//   advanceGait(dt, speed): 歩く動きを進める
//   speed: 通るときの速さ（既定 1.6 m/s）
//   actions: false にすると、操作（interactable）を登録しない
//
// フック: 判定 portal:use（出入口の id）、通知 portal:enter（{ id, from, to }）/ portal:failed（{ id, from, to, code }）
import { pointOf } from '../../world/point.js';
import { wrapAngle } from '../../util.js';

const call = (value, ...args) => (typeof value === 'function' ? value(...args) : value);

// 書き忘れは、案内が出ないだけで気付けないため、追加するときに知らせる
function checkPortal(portal) {
  const problem = typeof portal?.id !== 'string' || !portal.id ? 'id（文字列）が必要です'
    : !Array.isArray(portal.rooms) || portal.rooms.length !== 2 ? 'rooms: [部屋の id, 部屋の id] が必要です'
    : portal.anchor === undefined || portal.anchor === null ? 'anchor（近づく位置）が必要です'
    : typeof portal.destination !== 'function' && typeof portal.destinationRef !== 'function'
      ? 'destination(from)（通り抜けた先の { x, z } を返す関数）が必要です' : null;
  if (problem) throw new Error(`出入口 ${portal?.id ?? ''}: ${problem}`);
  if (!portal.anchor.getWorldPosition) pointOf(portal.anchor, { name: `出入口 ${portal.id}: anchor`, partial: true });
  return portal;
}

export function createPortals({
  portals = [],
  room: initialRoom,
  firstRoom = () => undefined,
  player: { group: player },
  view = {},
  posture = {},
  canUse: canUseAll = () => true,
  advanceGait = () => {},
  speed = 1.6,
  approachRange = 2.5,
  destinations,
  hooks
}) {
  let room = initialRoom;
  // 部屋は後から登録されることもあるため、使うときに決める
  const currentRoom = () => (room ??= firstRoom());
  let active = null; // { portal, from, to, phase: 'prepare' | 'crossing' | 'finish' }
  portals = portals.map(checkPortal);
  const byId = new Map(portals.map((portal) => [portal.id, portal]));
  const point = player.position.clone();

  // anchor のワールド座標（three.js のオブジェクトでなければ、そのまま位置として使う）
  const anchorOf = (portal) => (portal.anchor.getWorldPosition ? portal.anchor.getWorldPosition(point)
    : Array.isArray(portal.anchor) ? pointOf(portal.anchor) : portal.anchor);
  function distanceTo(portal) {
    const p = anchorOf(portal);
    return Math.hypot(p.x - player.position.x, p.z - player.position.z);
  }
  const otherRoom = (portal, from) => (portal.rooms[0] === from ? portal.rooms[1] : portal.rooms[0]);

  function canApproach(id) {
    const portal = byId.get(id);
    return Boolean(
      portal &&
        !active &&
        portal.rooms.includes(currentRoom()) &&
        !posture.isProne?.() &&
        !posture.isJumping?.() &&
        !posture.isSitting?.() &&
        player.position.y === 0 &&
        canUseAll() &&
        (portal.canUse?.() ?? true)
    );
  }
  function canUse(id) {
    const portal = byId.get(id);
    return Boolean(canApproach(id) && distanceTo(portal) <= (portal.reach ?? 0.62));
  }
  // その場で使える出入口だけでなく、自動接近すれば使える出入口も選ぶ。
  function approachable(maxDistance) {
    let best = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const portal of portals) {
      if (call(portal.auto) || !canApproach(portal.id)) continue;
      const distance = distanceTo(portal);
      const limit = Math.max(portal.reach ?? 0.62, maxDistance ?? portal.approachRange ?? approachRange);
      if (distance <= limit && distance < bestDistance) {
        bestDistance = distance;
        best = portal;
      }
    }
    return best;
  }
  // 使える出入口のうち、最も近いもの
  function nearby() {
    let best = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const portal of portals) {
      if (call(portal.auto) || !canUse(portal.id)) continue;
      const distance = distanceTo(portal);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = portal;
      }
    }
    return best;
  }
  function use(id = nearby()?.id) {
    if (!canUse(id) || (hooks && !hooks.check('portal:use', id))) return false;
    const portal = byId.get(id);
    active = { portal, from: room, to: otherRoom(portal, room), phase: 'prepare' };
    return true;
  }

  function walkToward(dt, target) {
    const pos = player.position;
    const dx = target.x - pos.x;
    const dz = target.z - pos.z;
    const distance = Math.hypot(dx, dz);
    const step = Math.min(distance, speed * dt);
    if (distance > 0) {
      pos.x += (dx * step) / distance;
      pos.z += (dz * step) / distance;
      const yaw = view.firstPerson?.() ? view.yaw() : Math.atan2(dx, dz);
      player.rotation.y += wrapAngle(yaw - player.rotation.y) * Math.min(1, dt * 12);
      advanceGait(dt, speed);
    }
    return step > 0;
  }

  // 移動の処理に登録する。出入口を使っている間は、通常の移動の代わりにこの動きを行う
  const controller = {
    active: () => active !== null,
    update(dt) {
      const current = active;
      if (!current) return false;
      // 演出や移動先の指定が失敗しても、操作できない状態を残さない
      try {
        return advance(current, dt);
      } catch (error) {
        console.error(error);
        if (current.phase === 'finish') active = null;
        else fail(current, 'transition-failed');
        return false;
      }
    }
  };
  function fail(current, code) {
    active = null;
    hooks?.emit('portal:failed', { id: current.portal.id, from: current.from, to: current.to, code });
    return false;
  }
  function advance(current, dt) {
    const info = { portal: current.portal, from: current.from, to: current.to };
    if (current.phase === 'prepare') {
      if (current.portal.prepare && !current.portal.prepare(dt, info)) return false;
      current.phase = 'crossing';
    }
    if (current.phase === 'crossing') {
      let destination = current.portal.destination?.(current.from);
      let arrivalYaw;
      if (current.portal.destinationRef) {
        const resolved = destinations?.resolveSync(current.portal.destinationRef(current.from))
          ?? { ok: false, code: 'no-destination-registry' };
        const pos = resolved.arrival?.position;
        destination = Array.isArray(pos) ? { x: pos[0], z: pos[2] } : pos;
        arrivalYaw = resolved.arrival?.yaw;
        if (!resolved.ok) return fail(current, resolved.code);
      }
      if (!Number.isFinite(destination?.x) || !Number.isFinite(destination.z)) return fail(current, 'invalid-arrival');
      if (current.portal.teleport) {
        const facing = arrivalYaw ?? current.portal.facing?.(current.from);
        player.position.x = destination.x;
        player.position.z = destination.z;
        if (facing !== undefined) {
          player.rotation.y = facing;
          view.setYaw?.(facing);
        }
      }
      const walking = current.portal.teleport
        ? false
        : walkToward(dt, current.portal.waypoint?.(current.from, player.position, destination) ?? destination);
      if (Math.hypot(player.position.x - destination.x, player.position.z - destination.z) < 0.001) {
        room = current.to;
        current.phase = 'finish';
        hooks?.emit('portal:enter', { id: current.portal.id, from: current.from, to: current.to });
        if (current.portal.teleport && !current.portal.finish && active === current) active = null;
      }
      return walking;
    }
    if (!current.portal.finish || current.portal.finish(dt, info)) active = null;
    return false;
  }

  // 出入口を追加する。取り消す関数を返す
  function add(portal) {
    checkPortal(portal);
    if (byId.has(portal.id)) throw new Error(`出入口 ${portal.id} はすでにあります`);
    byId.set(portal.id, portal);
    portals.push(portal);
    // 通っている途中でも取り除く。通り終えるまでの動きは active の出入口で続ける
    return () => {
      if (byId.get(portal.id) === portal) byId.delete(portal.id);
      portals = portals.filter((other) => other !== portal);
    };
  }

  return {
    controller,
    add,
    room: currentRoom,
    setRoom: (next) => {
      room = next;
    },
    isUsing: (id) => (id ? active?.portal.id === id : active !== null),
    // 使っている出入口の { portal, from, to, phase }（なければ null）
    current: () => active,
    list: () => [...portals],
    canUse,
    canApproach,
    nearby,
    approachable,
    anchorPosition: anchorOf,
    approachRange,
    use,
    distanceTo: (id) => distanceTo(byId.get(id))
  };
}

// createPlayer の戻り値から、出入口に必要な接続を作る
const playerDefaults = (player) => player && {
  player,
  view: {
    firstPerson: player.firstPerson,
    yaw: () => player.view.state.yaw,
    setYaw: (yaw) => player.view.setYaw(yaw)
  },
  posture: {
    isProne: () => player.movement.isProne(),
    isJumping: () => player.movement.jump.active,
    isSitting: () => player.sitState.active
  },
  advanceGait: (dt, speed) => player.gait.advance(dt, speed)
};

export default function portal({ actions = true, ...options } = {}) {
  return {
    id: 'portal',
    hooks: ['portal:enter', 'portal:failed', 'portal:use'],
    setup(context) {
      const { player } = context;
      if (!player && !options.player?.group) throw new Error('portal プラグインは createPlayer の後に登録してください');
      const api = createPortals({
        hooks: context.hooks,
        firstRoom: () => context.registry('room').entries()[0]?.[0],
        ...playerDefaults(player),
        ...options
      });
      context.register('movement', 'portal', api.controller);
      // 出入口を通っている間は、近くの操作を選ばない
      context.hooks.guard('action:find', () => !api.current());
      context.hooks.on('portal:failed', () => context.ui?.showToast?.(context.t('portal.failed')));
      // auto の出入口は、届く距離に入ったら使う（入ったまま戻ってこないよう、出るまで同じ出入口は使わない）
      let inside = new Set();
      context.hooks.on('player:before-update', () => {
        const now = new Set();
        for (const portal of api.list()) {
          if (!call(portal.auto) || api.distanceTo(portal.id) > (portal.reach ?? 0.62)) continue;
          now.add(portal.id);
          if (!inside.has(portal.id) && api.canUse(portal.id)) api.use(portal.id);
        }
        inside = now;
      }, { active: () => Boolean(api.current()) });
      // 出入口の操作は、ほかの操作より先に判定する（stage: first）
      if (actions)
        context.register('interactable', 'portal', {
          stage: 'first',
          action: () => {
            const near = api.approachable();
            if (!near) return null;
            const target = api.anchorPosition(near);
            return {
              target: target.clone?.() ?? target,
              reach: near.reach ?? 0.62,
              approach: true,
              approachRange: near.approachRange ?? api.approachRange,
              available: () => api.canApproach(near.id),
              approachTarget: () => {
                const current = api.anchorPosition(near);
                return current.clone?.() ?? current;
              },
              approachStopDistance: Math.max(0.12, (near.reach ?? 0.62) - 0.08),
              verb: call(near.verb, api.room()) ?? context.t('worldLink.verb'),
              name: call(near.name, api.room()) ?? near.id,
              run: () => api.use(near.id)
            };
          }
        });
      return api;
    }
  };
}
