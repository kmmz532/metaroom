// エリア（部屋・廊下など、歩ける1つの空間）。登録先 area にエリアを登録し、今いるエリアの範囲に収める。
//
//   const areas = createAreas(host, { current: () => 'room' });
//
// 登録先 area の値
//   bounds: 歩ける範囲 { minX, maxX, minZ, maxZ }
//   camera: 省略可。{ margin, bounds }（カメラが範囲の外へ出られる距離。既定 0。bounds はカメラだけの範囲で、既定は歩ける範囲）
//   colliders(): 省略可。このエリアにいる間の当たり判定の箱の配列
//   supports(): 省略可。このエリアにいる間の乗れる箱の配列
//   viewDistance: 省略可。描画距離の設定が「標準」のときに、何 m 先まで描くか。既定 30
//   group: 省略可。このエリアの three.js のグループ。今いるエリアと移る先のエリアだけを表示する
//          （ほかのエリアも見せる場合は、フック area:visible（書き換え）で true を返す）
//   build(): 省略可。中身を分けて組み立てるジェネレーターを返す。起動後に少しずつ進め、先に入ったときは残りを一度に済ませる（world/area-build.js）
//   prepare(): 省略可。表示する前に読み込む素材があれば、読み込んで Promise を返す（world/area-warmup.js が呼ぶ）
//   preview(): 省略可。入るまで中身を作らないエリアで、先にシェーダーを作るための見本を返す（world/area-warmup.js）
//
// 今いるエリアは current() で決める（portal プラグインがあれば、そのエリア）。
// 移る途中のエリアは next() で決める（カメラの範囲を先に移すため。既定は current と同じ）
import * as THREE from 'three';
import { buildArea } from './area-build.js';

const EVERYWHERE = { minX: -Infinity, maxX: Infinity, minZ: -Infinity, maxZ: Infinity };

export function createAreas(host, { current, next = current } = {}) {
  const { registries, hooks } = host;
  if (!registries.has('area')) registries.define('area');
  const areas = registries.of('area');
  // current を省略すると、最初に登録したエリアにいるものとする
  const currentId = () => current?.() ?? areas.entries()[0]?.[0];
  const get = (id) => (id == null ? null : (areas.get(id) ?? null));
  // 今いるエリアは、組み立てが途中でも、ここで終わらせてから使う
  const here = () => {
    const area = get(currentId());
    buildArea(area);
    return area;
  };

  // 位置を今いるエリアの範囲に収める（r はプレイヤーの半径）
  function clamp(pos, r = 0) {
    const b = here()?.bounds;
    if (!b) return;
    pos.x = THREE.MathUtils.clamp(pos.x, b.minX + r, b.maxX - r);
    pos.z = THREE.MathUtils.clamp(pos.z, b.minZ + r, b.maxZ - r);
  }

  // カメラの範囲。エリアを移るときは、次のエリアの範囲へ滑らかに移す
  const camera = { ...EVERYWHERE };
  let cameraReady = false;
  function cameraBounds(dt = 0) {
    const area = get(next?.() ?? currentId()) ?? here();
    if (!area?.bounds) return camera;
    const margin = area.camera?.margin ?? 0;
    for (const [key, sign] of [
      ['minX', -1],
      ['maxX', 1],
      ['minZ', -1],
      ['maxZ', 1]
    ]) {
      const goal = (area.camera?.bounds ?? area.bounds)[key] + sign * margin;
      camera[key] = cameraReady && Number.isFinite(camera[key]) ? THREE.MathUtils.damp(camera[key], goal, 6, dt) : goal;
    }
    cameraReady = true;
    return camera;
  }

  // 今いるエリアが変わったら、対で知らせる（area:leave → area:enter）
  let announced = undefined;
  function announceArea() {
    const id = currentId() ?? null;
    if (id === announced) return;
    const from = announced ?? null;
    if (from != null) hooks?.emit('area:leave', { id: from, to: id });
    announced = id;
    if (id != null) hooks?.emit('area:enter', { id, from });
  }

  // group を持つエリアの表示を切り替える。毎フレーム呼ぶ
  function updateVisibility() {
    announceArea();
    const shown = new Set([currentId(), next?.()]);
    for (const [id, area] of areas.entries()) {
      if (!area.group) continue;
      const shows = shown.has(id);
      const visible = hooks ? hooks.applyFilters('area:visible', shows, id) : shows;
      if (visible) buildArea(area);
      area.group.visible = visible;
    }
  }

  return {
    updateVisibility,
    current: here,
    currentId,
    get,
    clamp,
    bounds: () => here()?.bounds ?? EVERYWHERE,
    cameraBounds,
    colliders: () => here()?.colliders?.() ?? [],
    supports: () => here()?.supports?.() ?? []
  };
}
