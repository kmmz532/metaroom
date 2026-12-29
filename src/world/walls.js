// 壁と部屋の形（制作者向けの addWall・addRoom）。出入口と窓は壁の1枚の形から切り抜くため、継ぎ目や重なりができない。
import * as THREE from 'three';

const fail = (message) => { throw new Error(message); };

// 開口部を壁の左端からの範囲に直し、重なりとはみ出しを調べる。at は壁の中央からの距離
export function openingsOf(list, length, height) {
  const spans = (list ?? []).map((opening, i) => {
    const unknown = Object.keys(opening).filter((key) => !['at', 'width', 'height', 'bottom'].includes(key));
    if (unknown.length) fail(`openings[${i}]: 知らない項目 ${unknown.join('・')}（使えるのは at・width・height・bottom）`);
    const { at = 0, width = 1, height: high = 2.1, bottom = 0 } = opening;
    if (![at, width, high, bottom].every(Number.isFinite) || width <= 0 || high <= 0 || bottom < 0)
      fail(`openings[${i}]: at・width・height・bottom は数で指定してください`);
    const span = { left: length / 2 + at - width / 2, right: length / 2 + at + width / 2, bottom, top: bottom + high };
    if (span.left < 0 || span.right > length || span.top > height)
      fail(`openings[${i}]: 壁（幅 ${+length.toFixed(3)} m、高さ ${height} m）からはみ出しています`);
    return span;
  }).sort((a, b) => a.left - b.left);
  spans.forEach((span, i) => { if (i && span.left < spans[i - 1].right) fail('openings: 開口部どうしが横に重なっています'); });
  return spans;
}

// 壁の形。中央の下端が原点、幅は x、厚みは z
export function wallGeometry(length, height, thickness, spans) {
  const outline = [[0, 0]];
  for (const { left, right, bottom, top } of spans) {
    if (bottom > 0) continue;
    // 天井まで開いた出入口は、壁を分けて作る必要があるため、わずかに残す
    const y = Math.min(top, height - 0.001);
    outline.push([left, 0], [left, y], [right, y], [right, 0]);
  }
  outline.push([length, 0], [length, height], [0, height]);
  const unique = outline.filter(([x, y], i) => !i || x !== outline[i - 1][0] || y !== outline[i - 1][1]);
  const point = ([x, y]) => new THREE.Vector2(x, y);
  const shape = new THREE.Shape(unique.map(point));
  for (const { left, right, bottom, top } of spans)
    if (bottom > 0) shape.holes.push(new THREE.Path([[left, bottom], [left, top], [right, top], [right, bottom]].map(point)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geometry.userData.metricUV = true;
  return geometry.translate(-length / 2, 0, -thickness / 2);
}

// 床から離れた開口部のうち、人が通れる大きさ。これより小さいものは窓とみなす
const PASSAGE = { width: 0.6, height: 1.8 };

// 通れない範囲 { at: 中央からの位置, width, height, top }。窓は全高を塞ぐ。
// 階段の上などにある出入口は、下の壁だけを残し、その上面（top）に乗れるようにする
export function solidParts(length, height, spans) {
  const solid = [];
  const add = (left, right, high, top) => {
    if (right - left > 0.001) solid.push({ at: (left + right) / 2 - length / 2, width: right - left, height: high, top });
  };
  let from = 0;
  for (const { left, right, bottom, top } of spans) {
    if (bottom > 0 && (right - left < PASSAGE.width || top - bottom < PASSAGE.height - 1e-6)) continue;
    add(from, left, height, false);
    if (bottom > 0) add(left, right, bottom, true);
    from = right;
  }
  add(from, length, height, false);
  return solid;
}

export const SIDES = {
  north: { x: 0, z: -1 }, south: { x: 0, z: 1 }, east: { x: 1, z: 0 }, west: { x: -1, z: 0 }
};

// 隣の部屋の床の中央と、省く壁。room は addRoom の戻り値、side は room のどちら側か、
// at は room の中央から見た横のずれ（開口部の at と同じ向き）
export function besideRoom({ room, side, at = 0 }, { size, height, thickness }) {
  if (!room?.walls || !room.size) fail('beside.room には addRoom の戻り値を指定してください');
  if (!SIDES[side]) fail(`beside.side: 知らない向き ${side}（使えるのは ${Object.keys(SIDES).join('・')}）`);
  if (!Number.isFinite(at)) fail('beside.at は数で指定してください');
  if (!room.walls[side]) fail(`beside: 隣の部屋の ${side} の壁は open で省かれています。壁を残し、openings で出入口を作ってください`);
  const { x, z } = SIDES[side];
  const across = z !== 0, along = across ? 0 : 1;
  // 共有する壁より広い・高いと、壁のない隙間ができる
  const reach = Math.abs(at) + size[along] / 2 + thickness, limit = room.size[along] / 2 + room.thickness;
  if (reach > limit + 1e-6 || height > room.height + 1e-6)
    fail(`beside: 隣の部屋の ${side} の壁（幅 ${+(limit * 2).toFixed(3)} m、高さ ${room.height} m）からはみ出しています。広い・高いほうの部屋を先に作り、狭いほうに beside を指定してください`);
  const away = (across ? (room.size[1] + size[1]) : (room.size[0] + size[0])) / 2 + room.thickness;
  return {
    position: [room.position[0] + x * away + (across ? at : 0), room.position[1], room.position[2] + z * away + (across ? 0 : at)],
    open: Object.keys(SIDES).find((key) => SIDES[key].x === -x && SIDES[key].z === -z)
  };
}

// 壁の内側の表面の { position, yaw }。yaw は部屋の内側を向く（物の正面は +Z）。
// at は部屋の中央から見た横のずれ（開口部の at と同じ向き）、y は床からの高さ、out は壁の表面から離す距離
export function onWall({ position: [x, floor, z], size: [width, depth], height, openings }, side, { at = 0, y = 1.4, out = 0, ...unknown } = {}) {
  const names = Object.keys(unknown);
  if (names.length) fail(`onWall: 知らない項目 ${names.join('・')}（使えるのは at・y・out）`);
  if (!SIDES[side]) fail(`onWall: 知らない向き ${side}（使えるのは ${Object.keys(SIDES).join('・')}）`);
  if (![at, y, out].every(Number.isFinite)) fail('onWall: at・y・out は数で指定してください');
  const { x: dx, z: dz } = SIDES[side];
  const length = dz ? width : depth;
  if (Math.abs(at) > length / 2 || y < 0 || y > height) fail(`onWall: ${side} の壁（幅 ${length} m、高さ ${height} m）からはみ出しています`);
  const hole = openings[side]?.find(({ at: centre = 0, width: wide = 1, height: high = 2.1, bottom = 0 }) =>
    Math.abs(at - centre) < wide / 2 && y >= bottom && y < bottom + high);
  if (hole) fail(`onWall: ${side} の壁の at ${at}・y ${y} は、出入口か窓の中です`);
  return {
    position: [x + dx * (width / 2 - out) + (dz ? at : 0), floor + y, z + dz * (depth / 2 - out) + (dz ? 0 : at)],
    yaw: Math.atan2(-dx, -dz) + 0
  };
}

// 部屋の床・天井・壁の置き方。size は内側の [幅, 奥行き]。壁は内側の外へ厚みを持たせ、角は南北の壁が受け持つ
export function roomLayout({ size: [width, depth], thickness, open = [] }) {
  const over = (side) => (open.includes(side) ? 0 : thickness);
  const slab = {
    x: (over('east') - over('west')) / 2, z: (over('south') - over('north')) / 2,
    width: width + over('east') + over('west'), depth: depth + over('north') + over('south')
  };
  const walls = {};
  for (const [side, { x, z }] of Object.entries(SIDES)) {
    if (open.includes(side)) continue;
    const across = z !== 0;
    walls[side] = {
      x: across ? slab.x : x * (width + thickness) / 2, z: across ? z * (depth + thickness) / 2 : 0,
      length: across ? slab.width : depth, shift: across ? -slab.x : 0,
      yaw: across ? 0 : Math.PI / 2
    };
  }
  return { slab, walls };
}
