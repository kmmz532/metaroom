// 部屋（部屋・廊下など、歩ける1つの空間）。登録先 room に部屋を登録し、今いる部屋の範囲に収める。
//
//   const rooms = createRooms(host, { current: () => 'room' });
//
// 登録先 room の値
//   bounds: 歩ける範囲 { minX, maxX, minZ, maxZ }
//   camera: 省略可。{ margin, bounds }（カメラが範囲の外へ出られる距離。既定 0。bounds はカメラだけの範囲で、既定は歩ける範囲）
//   colliders(): 省略可。この部屋にいる間の当たり判定の箱の配列
//   avatarCollision: 省略可。身体（AvatarEntity）の当たり判定の部屋ごとの既定
//     'soft'（柔らかい、既定）・'hard'・'none'・false。個体の collider 指定が勝つ
//   cameraCutaway: 省略可。三人称カメラとアバターの間の壁と天井は、指定がなくても自動で隠す（箱と平面でできた物）。false で隠さない。
//   低い壁を残す場合や、壁と飾りをまとめて隠す場合に指定する
//   { parts: [{ object, lower?, bounds: { min: {x,y,z}, max: {x,y,z} } }], roof?: { object, cameraHeight } }
//   object はカットする壁、lower はカット中に残す低い壁。衝突判定や壁の実体は変えない。
//   三人称以外・写真モード・別ルームでは自動で元の表示へ戻す。
//   supports(): 省略可。この部屋にいる間の乗れる箱の配列
//   viewDistance: 省略可。描画距離の設定が「標準」のときに、何 m 先まで描くか。既定 30
//   group: 省略可。この部屋の three.js のグループ。今いる部屋と移る先の部屋だけを表示する
//          （ほかの部屋も見せる場合は、フック room:visible（書き換え）で true を返す）
//   build(): 省略可。中身を分けて組み立てるジェネレーターを返す。起動後に少しずつ進め、先に入ったときは残りを一度に済ませる（world/area-build.js）
//   prepare(): 省略可。表示する前に読み込む素材があれば、読み込んで Promise を返す（world/area-warmup.js が呼ぶ）
//   preview(): 省略可。入るまで中身を作らない部屋で、先にシェーダーを作るための見本を返す（world/area-warmup.js）
//
// 今いる部屋は current() で決める（portal プラグインがあれば、その部屋）。
// enter(id) は、出入口を通らずに、今いる部屋を変える（乗り物で移る・保存した場所から始めるなど）。change(id) で行う
// 移る途中の部屋は next() で決める（カメラの範囲を先に移すため。既定は current と同じ）
import * as THREE from 'three';
import { buildRoom } from './area-build.js';

const EVERYWHERE = { minX: -Infinity, maxX: Infinity, minZ: -Infinity, maxZ: Infinity };

export function createRooms(host, { current, next = current, change } = {}) {
  const { registries, hooks } = host;
  if (!registries.has('room')) registries.define('room');
  const rooms = registries.of('room');
  let entered = null;
  // current を省略すると、最初に登録した部屋にいるものとする
  const currentId = () => current?.() ?? entered ?? rooms.entries()[0]?.[0];
  const get = (id) => (id == null ? null : (rooms.get(id) ?? null));
  // 今いる部屋は、組み立てが途中でも、ここで終わらせてから使う
  const here = () => {
    const room = get(currentId());
    buildRoom(room);
    return room;
  };

  // 位置を今いる部屋の範囲に収める（r はプレイヤーの半径）
  function clamp(pos, r = 0) {
    const b = here()?.bounds;
    if (!b) return;
    pos.x = THREE.MathUtils.clamp(pos.x, b.minX + r, b.maxX - r);
    pos.z = THREE.MathUtils.clamp(pos.z, b.minZ + r, b.maxZ - r);
  }

  // カメラの範囲。部屋を移るときは、次の部屋の範囲へ滑らかに移す
  const camera = { ...EVERYWHERE };
  let cameraReady = false;
  function cameraBounds(dt = 0) {
    const room = get(next?.() ?? currentId()) ?? here();
    if (!room?.bounds) return camera;
    const margin = room.camera?.margin ?? 0;
    for (const [key, sign] of [
      ['minX', -1],
      ['maxX', 1],
      ['minZ', -1],
      ['maxZ', 1]
    ]) {
      const goal = (room.camera?.bounds ?? room.bounds)[key] + sign * margin;
      camera[key] = cameraReady && Number.isFinite(camera[key]) ? THREE.MathUtils.damp(camera[key], goal, 6, dt) : goal;
    }
    cameraReady = true;
    return camera;
  }

  // 今いる部屋が変わったら、対で知らせる（room:leave → room:enter）
  let announced = undefined;
  function announceRoom() {
    const id = currentId() ?? null;
    if (id === announced) return;
    const from = announced ?? null;
    if (from != null) hooks?.emit('room:leave', { id: from, to: id });
    announced = id;
    if (id != null) hooks?.emit('room:enter', { id, from });
  }

  // group を持つ部屋の表示を切り替える。毎フレーム呼ぶ
  function updateVisibility() {
    announceRoom();
    const shown = new Set([currentId(), next?.()]);
    for (const [id, room] of rooms.entries()) {
      if (!room.group) continue;
      const shows = shown.has(id);
      const visible = hooks ? hooks.applyFilters('room:visible', shows, id) : shows;
      if (visible) buildRoom(room);
      room.group.visible = visible;
    }
  }

  function enter(id) {
    if (!rooms.get(id)) throw new Error(`部屋 ${id} は登録されていません`);
    if (change?.(id) !== true) entered = id;
  }

  return {
    updateVisibility,
    enter,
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
