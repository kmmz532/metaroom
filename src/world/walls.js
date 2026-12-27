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
