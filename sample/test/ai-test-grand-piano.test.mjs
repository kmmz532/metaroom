import assert from 'node:assert/strict';
import test from 'node:test';
import { createGrandPiano } from '../../src/plugins/piano/index.js';
import { seatFront } from '../../src/player/sitting.js';
import { GRAND_PIANO_PLACEMENT } from '../rooms/ai-test-room/grand-piano.js';
import { buildLayout, ROOMS } from '../rooms/ai-test-room/layout.js';

// 部屋L（ロッジア）のピアノ配置を数値で検証する。
// 座標は ai-test-room 原点からの相対座標で扱う（部屋Lは x 18..30、z -42..-30）。
const { dx, dz, yaw } = GRAND_PIANO_PLACEMENT;
const piano = createGrandPiano({ position: [dx, 0, dz], yaw });
const stubBox = () => ({ position: { set() {} }, rotation: {}, visible: true });
const { partitions } = buildLayout({
  x: 0, z: 0, box: stubBox, material: () => ({})
});
const obstacles = [...partitions, ...piano.colliders];
const inside = (point, collider, inflate = 0) =>
  point.x > collider.minX - inflate && point.x < collider.maxX + inflate &&
  point.z > collider.minZ - inflate && point.z < collider.maxZ + inflate;

test('部屋Lのピアノは東寄りで、開口を塞がない', () => {
  const room = ROOMS.L;
  assert.ok(dx > room.x, '部屋Lの東寄り');
  // 西の開口（x=18、z -37.5..-34.5）と北の開口（z=-30、x 21.5..26.5）に
  // ピアノ・椅子のコライダーがかからない
  for (const collider of piano.colliders) {
    assert.ok(collider.minX > 18 + 3, `西開口から離れている: ${collider.id}`);
    assert.ok(collider.maxZ < -30 - 3, `北開口から離れている: ${collider.id}`);
    // 部屋の中に収まる（東壁 x=30、南壁 z=-42 の内側）
    assert.ok(collider.maxX < 29.94, `東壁の内側: ${collider.id}`);
    assert.ok(collider.minZ > -41.94 && collider.maxZ < -30.06, `南北の内側: ${collider.id}`);
  }
});

test('椅子の接近点はコライダーの外で、座席から鍵盤に届く', () => {
  const front = seatFront(piano.seat);
  for (const collider of obstacles)
    assert.ok(!inside(front, collider, 0.25), `接近点が ${collider.id} の外`);
  // 座った位置から操作対象までの距離が reach（1.45）の内側
  const seat = { x: piano.seat.x, z: piano.seat.wz };
  assert.ok(Math.hypot(seat.x - piano.target.x, seat.z - piano.target.z) < 0.5);
  assert.equal(piano.seat.faceYaw, Math.PI / 2); // 東を向いて座る
});

test('西・北どちらの開口からも椅子の接近点まで歩いて行ける', () => {
  // プレイヤー半径 0.25 で膨らませたコライダーを避ける格子探索
  const step = 0.2;
  const bounds = { minX: 16, maxX: 30, minZ: -42, maxZ: -28 };
  const key = (ix, iz) => `${ix},${iz}`;
  const cellOf = (point) => [
    Math.round((point.x - bounds.minX) / step),
    Math.round((point.z - bounds.minZ) / step)
  ];
  const blocked = (ix, iz) => {
    const point = { x: bounds.minX + ix * step, z: bounds.minZ + iz * step };
    return obstacles.some((collider) => inside(point, collider, 0.25));
  };
  const reachableFrom = (start) => {
    const goal = cellOf(seatFront(piano.seat));
    const seen = new Set([key(...cellOf(start))]);
    const queue = [cellOf(start)];
    while (queue.length) {
      const [ix, iz] = queue.shift();
      if (ix === goal[0] && iz === goal[1]) return true;
      for (const [jx, jz] of [[ix + 1, iz], [ix - 1, iz], [ix, iz + 1], [ix, iz - 1]]) {
        const point = { x: bounds.minX + jx * step, z: bounds.minZ + jz * step };
        if (point.x < bounds.minX || point.x > bounds.maxX ||
            point.z < bounds.minZ || point.z > bounds.maxZ) continue;
        if (seen.has(key(jx, jz)) || blocked(jx, jz)) continue;
        seen.add(key(jx, jz));
        queue.push([jx, jz]);
      }
    }
    return false;
  };
  assert.ok(reachableFrom({ x: 17, z: -36 }), '西の開口（部屋H側）から到達できる');
  assert.ok(reachableFrom({ x: 24, z: -29 }), '北の開口（部屋K側）から到達できる');
});
