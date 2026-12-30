// 今いる部屋で、身体が当たる物・乗れる面・座れる場所。部屋、createPlayer の指定、プラグインの登録を合わせて返す
import { resolveAvatarPush } from './avatar-push.js';
import { withColliderSupports } from './spatial.js';

// 体を1歩進める間・操作を選ぶ間は during(run) で包む。一覧を1度だけ集め、物の多い部屋で何度も集め直さないようにする
export function createSurroundings({ host, hooks, rooms, world, seats }) {
  // topY を持つコライダーは、そのまま乗れる面でもある。player:colliders に
  // 足すだけで台座などに乗れるよう、supports 側にも自動で含める
  // （同じ箱が両方に登録されていても重複させない）
  const collidersForRoom = (room, resolvePush) =>
    hooks.applyFilters('player:colliders', [...(world?.colliders?.() ?? []), ...rooms.colliders()],
      { room, resolveAvatarPush: resolvePush });
  const gatherColliders = () => {
    const room = rooms.currentId();
    const resolvePush = (entity, dx, dz, collider) => resolveAvatarPush(entity, dx, dz, {
      collider,
      colliders: () => collidersForRoom(room),
      clampToRoom: (position, bodyRadius) => {
        if (typeof world?.clampToRoom === 'function') return world.clampToRoom(position, bodyRadius);
        rooms.clamp(position, bodyRadius);
        return true;
      }
    });
    return collidersForRoom(room, resolvePush);
  };
  let held = null; // during の間に集めた一覧
  const colliders = () => (held ? (held.colliders ??= gatherColliders()) : gatherColliders());
  const gatherSupports = () => hooks.applyFilters('player:supports',
    withColliderSupports([...(world?.supports?.() ?? []), ...rooms.supports()], colliders()));
  const supports = () => (held ? (held.supports ??= gatherSupports()) : gatherSupports());
  function during(run) {
    if (held) return run();
    held = {};
    try { return run(); } finally { held = null; }
  }
  // 座れる場所。seats に渡した物・登録先 seat に登録した物（room を指定した物はその部屋にいる間）・createObjects で置いた物
  const currentSeats = () => {
    const room = rooms.currentId() ?? null;
    const registered = host.registries.of('seat').values().map((entry) => entry.seat ?? entry)
      .filter((seat) => seat.room === undefined || seat.room === room);
    return hooks.applyFilters('player:seats', [...new Set([...seats(), ...registered])], { room });
  };
  return { colliders, supports, currentSeats, during };
}
