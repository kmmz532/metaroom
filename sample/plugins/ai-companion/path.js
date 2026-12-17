// 当たり判定の箱（{ minX, maxX, minZ, maxZ }）を避ける経路を、格子の上の A* で求める
const inside = (p, b, r) => p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r;
export const isFree = (p, boxes, radius) => !boxes.some((b) => inside(p, b, radius));

// 線分が、radius だけ広げた箱のどれにも当たらないか
export function clearLine(from, to, boxes, radius) {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.08));
  for (let i = 1; i <= steps; i++) {
    const p = { x: from.x + ((to.x - from.x) * i) / steps, z: from.z + ((to.z - from.z) * i) / steps };
    if (!isFree(p, boxes, radius)) return false;
  }
  return true;
}

function createHeap() {
  const items = [];
  const swap = (a, b) => ([items[a], items[b]] = [items[b], items[a]]);
  return {
    get size() {
      return items.length;
    },
    push(cost, value) {
      items.push({ cost, value });
      for (let i = items.length - 1; i > 0; ) {
        const parent = (i - 1) >> 1;
        if (items[parent].cost <= items[i].cost) break;
        swap(parent, i);
        i = parent;
      }
    },
    pop() {
      swap(0, items.length - 1);
      const { value } = items.pop();
      for (let i = 0; ; ) {
        let next = i;
        for (const child of [2 * i + 1, 2 * i + 2])
          if (child < items.length && items[child].cost < items[next].cost) next = child;
        if (next === i) break;
        swap(i, next);
        i = next;
      }
      return value;
    }
  };
}

const NEIGHBOURS = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((z) => [x, z])).filter(([x, z]) => x || z);

// done(p) が真になる最も近い位置までの経由点を返す。届かなければ null
export function findPath(from, goal, { boxes, bounds, done, radius = 0.22, cell = 0.2, limit = 24000 }) {
  const point = ([x, z]) => ({ x: from.x + x * cell, z: from.z + z * cell });
  const key = (x, z) => x * 65536 + z;
  const free = new Map();
  const passable = (x, z) => {
    const id = key(x, z);
    if (!free.has(id)) {
      const p = point([x, z]);
      // 出発点が家具に近すぎるときは、離れるまでの間だけ隙間を狭く見る
      const r = Math.hypot(x, z) * cell < 0.45 ? radius * 0.3 : radius;
      const within = p.x >= bounds.minX && p.x <= bounds.maxX && p.z >= bounds.minZ && p.z <= bounds.maxZ;
      free.set(id, within && isFree(p, boxes, r));
    }
    return free.get(id);
  };
  const heuristic = (p) => Math.hypot(p.x - goal.x, p.z - goal.z);
  const start = key(0, 0);
  const costs = new Map([[start, 0]]);
  const parents = new Map();
  const closed = new Set();
  const open = createHeap();
  open.push(heuristic(from), [0, 0]);
  while (open.size && closed.size < limit) {
    const node = open.pop();
    const [x, z] = node;
    const id = key(x, z);
    if (closed.has(id)) continue;
    closed.add(id);
    const p = point(node);
    if (done(p)) {
      const path = [p];
      for (let at = id; parents.has(at); ) {
        const parent = parents.get(at);
        path.unshift(point(parent));
        at = key(...parent);
      }
      return smooth(path, boxes, radius);
    }
    for (const [dx, dz] of NEIGHBOURS) {
      const next = [x + dx, z + dz];
      const nextId = key(...next);
      if (closed.has(nextId) || !passable(...next)) continue;
      // 角を斜めに横切らない
      if (dx && dz && !(passable(x + dx, z) && passable(x, z + dz))) continue;
      const cost = costs.get(id) + Math.hypot(dx, dz) * cell;
      if (cost >= (costs.get(nextId) ?? Infinity)) continue;
      costs.set(nextId, cost);
      parents.set(nextId, node);
      open.push(cost + heuristic(point(next)), next);
    }
  }
  return null;
}

// まっすぐ歩ける区間の経由点を省く
function smooth(path, boxes, radius) {
  const result = [path[0]];
  for (let i = 0; i < path.length - 1; ) {
    let next = path.length - 1;
    while (next > i + 1 && !clearLine(path[i], path[next], boxes, radius)) next--;
    result.push(path[next]);
    i = next;
  }
  return result;
}

// center の近くで、center からまっすぐ歩いて行ける空いた位置を返す。yaw の左右から探す
export function freeSpotNear(center, yaw, { boxes, bounds, radius = 0.22 }) {
  for (const distance of [1.1, 0.8, 1.5, 0.5]) {
    for (const turn of [1.9, -1.9, 1.3, -1.3, 0.7, -0.7, 0, 2.5, -2.5, Math.PI]) {
      const p = { x: center.x + Math.sin(yaw + turn) * distance, z: center.z + Math.cos(yaw + turn) * distance };
      const within = p.x >= bounds.minX && p.x <= bounds.maxX && p.z >= bounds.minZ && p.z <= bounds.maxZ;
      if (within && isFree(p, boxes, radius) && clearLine(center, p, boxes, radius * 0.5)) return p;
    }
  }
  return { x: center.x, z: center.z };
}

// プレイヤーの左右どちらかの空いた位置。真後ろは3人称のカメラの前をふさぐため選ばない。なければ null
export function spotBeside(center, yaw, from, { boxes, radius = 0.22 }) {
  return (
    [1.9, -1.9]
      .map((turn) => ({ x: center.x + Math.sin(yaw + turn) * 1.2, z: center.z + Math.cos(yaw + turn) * 1.2 }))
      .filter((p) => isFree(p, boxes, radius) && clearLine(center, p, boxes, radius * 0.5))
      .sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z))[0] ?? null
  );
}
