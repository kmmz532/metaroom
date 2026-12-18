// 当たり判定の箱（{ minX, maxX, minZ, maxZ }）を避ける経路を、格子の上の A* で求める
const inside = (p, b, r) => p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r;
export function isFree(p, boxes, radius) {
  for (let i = 0; i < boxes.length; i++) if (inside(p, boxes[i], radius)) return false;
  return true;
}

// 線分が、radius だけ広げた箱のどれにも当たらないか
export function clearLine(from, to, boxes, radius) {
  // 線分を囲む範囲に掛からない箱は、調べる前に外す
  const pad = radius + 1e-6;
  const minX = Math.min(from.x, to.x) - pad;
  const maxX = Math.max(from.x, to.x) + pad;
  const minZ = Math.min(from.z, to.z) - pad;
  const maxZ = Math.max(from.z, to.z) + pad;
  const near = boxes.filter((b) => b.minX < maxX && b.maxX > minX && b.minZ < maxZ && b.maxZ > minZ);
  if (!near.length) return true;
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.08));
  const p = { x: 0, z: 0 };
  for (let i = 1; i <= steps; i++) {
    p.x = from.x + ((to.x - from.x) * i) / steps;
    p.z = from.z + ((to.z - from.z) * i) / steps;
    if (!isFree(p, near, radius)) return false;
  }
  return true;
}

// 費用の小さい順に取り出すヒープ
function createHeap() {
  const costs = [];
  const values = [];
  const swap = (a, b) => {
    const cost = costs[a];
    const value = values[a];
    costs[a] = costs[b];
    values[a] = values[b];
    costs[b] = cost;
    values[b] = value;
  };
  return {
    get size() {
      return costs.length;
    },
    push(cost, value) {
      costs.push(cost);
      values.push(value);
      for (let i = costs.length - 1; i > 0; ) {
        const parent = (i - 1) >> 1;
        if (costs[parent] <= costs[i]) break;
        swap(parent, i);
        i = parent;
      }
    },
    pop() {
      swap(0, costs.length - 1);
      costs.pop();
      const value = values.pop();
      for (let i = 0; ; ) {
        let next = i;
        const left = 2 * i + 1;
        if (left < costs.length && costs[left] < costs[next]) next = left;
        if (left + 1 < costs.length && costs[left + 1] < costs[next]) next = left + 1;
        if (next === i) break;
        swap(i, next);
        i = next;
      }
      return value;
    }
  };
}

// 隣のマスと、そこまでの長さ
const NEIGHBOURS = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((z) => [x, z, Math.hypot(x, z)])).filter(([x, z]) => x || z);

// done(p) が真になる最も近い位置までの経由点を返す。届かなければ null
export function findPath(from, goal, { boxes, bounds, done, radius = 0.22, cell = 0.2, limit = 24000 }) {
  // 出発点を (0, 0) とする格子。隣を調べても外へ出ないよう、bounds より1マス広く取る
  const x0 = Math.min(0, Math.floor((bounds.minX - from.x) / cell)) - 1;
  const z0 = Math.min(0, Math.floor((bounds.minZ - from.z) / cell)) - 1;
  const x1 = Math.max(0, Math.ceil((bounds.maxX - from.x) / cell)) + 1;
  const z1 = Math.max(0, Math.ceil((bounds.maxZ - from.z) / cell)) + 1;
  const width = z1 - z0 + 1;
  const size = (x1 - x0 + 1) * width;
  const key = (x, z) => (x - x0) * width + z - z0;
  const point = (id) => ({ x: from.x + (Math.floor(id / width) + x0) * cell, z: from.z + ((id % width) + z0) * cell });
  const free = new Uint8Array(size); // 0: 未確認、1: 通れる、2: 通れない
  const at = { x: 0, z: 0 };
  // 箱が覆うマスを先に塗り、マスごとに全部の箱を調べずに済ませる
  for (const b of boxes) {
    const fromX = Math.max(x0, Math.floor((b.minX - radius - from.x) / cell));
    const toX = Math.min(x1, Math.ceil((b.maxX + radius - from.x) / cell));
    const fromZ = Math.max(z0, Math.floor((b.minZ - radius - from.z) / cell));
    const toZ = Math.min(z1, Math.ceil((b.maxZ + radius - from.z) / cell));
    for (let x = fromX; x <= toX; x++) {
      at.x = from.x + x * cell;
      for (let z = fromZ; z <= toZ; z++) {
        at.z = from.z + z * cell;
        if (inside(at, b, radius)) free[key(x, z)] = 2;
      }
    }
  }
  // 出発点が家具に近すぎるときは、離れるまでの間だけ隙間を狭く見る
  const near = Math.ceil(0.45 / cell);
  for (let x = Math.max(x0, -near); x <= Math.min(x1, near); x++)
    for (let z = Math.max(z0, -near); z <= Math.min(z1, near); z++)
      if (Math.hypot(x, z) * cell < 0.45)
        free[key(x, z)] = isFree({ x: from.x + x * cell, z: from.z + z * cell }, boxes, radius * 0.3) ? 0 : 2;
  const passable = (x, z) => {
    const id = key(x, z);
    if (!free[id]) {
      const px = from.x + x * cell;
      const pz = from.z + z * cell;
      free[id] = px >= bounds.minX && px <= bounds.maxX && pz >= bounds.minZ && pz <= bounds.maxZ ? 1 : 2;
    }
    return free[id] === 1;
  };
  const start = key(0, 0);
  const costs = new Float64Array(size); // 0: 未到達（出発点は最初に閉じるため、区別しなくてよい）
  const parents = new Int32Array(size);
  const closed = new Uint8Array(size);
  let visited = 0;
  const open = createHeap();
  open.push(0, start);
  while (open.size && visited < limit) {
    const id = open.pop();
    if (closed[id]) continue;
    closed[id] = 1;
    visited++;
    const p = point(id);
    if (done(p)) {
      const path = [p];
      for (let node = id; node !== start; ) {
        node = parents[node];
        path.push(point(node));
      }
      return smooth(path.reverse(), boxes, radius);
    }
    const x = Math.floor(id / width) + x0;
    const z = (id % width) + z0;
    for (const [dx, dz, length] of NEIGHBOURS) {
      const nextId = key(x + dx, z + dz);
      if (closed[nextId] || !passable(x + dx, z + dz)) continue;
      // 角を斜めに横切らない
      if (dx && dz && !(passable(x + dx, z) && passable(x, z + dz))) continue;
      const cost = costs[id] + length * cell;
      if (costs[nextId] && cost >= costs[nextId]) continue;
      costs[nextId] = cost;
      parents[nextId] = id;
      const toGoal = Math.hypot(from.x + (x + dx) * cell - goal.x, from.z + (z + dz) * cell - goal.z);
      open.push(cost + toGoal, nextId);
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
export function spotBeside(center, yaw, from, { boxes, bounds, preferredSide, radius = 0.22 }) {
  return (
    [1.9, -1.9]
      .map((turn) => ({ x: center.x + Math.sin(yaw + turn) * 1.2, z: center.z + Math.cos(yaw + turn) * 1.2, side: Math.sign(turn) }))
      .filter(p => !bounds || (p.x >= bounds.minX && p.x <= bounds.maxX && p.z >= bounds.minZ && p.z <= bounds.maxZ))
      .filter((p) => isFree(p, boxes, radius) && clearLine(center, p, boxes, radius * 0.5))
      .sort((a, b) => (Number(b.side === preferredSide) - Number(a.side === preferredSide)) || Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z))[0] ?? null
  );
}
