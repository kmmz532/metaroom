// addRoom の部屋のうち、カメラから見えない部屋の中身を描かない。
// カメラのいる部屋から、出入口が画面に占める範囲を絞りながら、見通せる部屋をたどる。たどれない部屋に、全体が収まる物だけを外す。
// 見えるはずの物を消さないため、次のとおり扱う。
//   壁・床・天井・扉・部屋をまたぐ物: 常に描く
//   カメラがどの部屋にもない: 何も外さない
//   開口部: 扉が閉じていても、見通せるとみなす
//   隠れた・取り除かれた壁や床や天井（カメラのために隠した物も）: 面の全体を開口部とみなす
import * as THREE from 'three';
import { BATCHED_LAYER } from '../mesh-ray.js';
import { SIDES } from './walls.js';

const EDGE = 0.08; // 壁に少し埋まる飾りも、部屋の中の物とみなす（壁の厚みより小さくする）
const NEAR = 0.5; // 開口部から、つながる部屋を探す距離
const RESCAN = 60; // 部屋と物を探し直す間隔（描画の回数）
const SHARES = 8; // 外さない物を調べる仕事を、分ける描画の回数
const MAX_STEPS = 500; // たどる回数の上限。超えたら、すべて描く
const FULL = [-1, -1, 1, 1];

const BATCHED = 1 << BATCHED_LAYER;
const registered = new WeakMap(); // 親 → 部屋の集まり

// addRoom から登録する。faces は { north・south・east・west・floor・ceiling: メッシュ。なければ undefined }。戻り値で取り消す
export function registerRoom(room) {
  if (!registered.has(room.parent)) registered.set(room.parent, new Set());
  registered.get(room.parent).add(room);
  return () => registered.get(room.parent)?.delete(room);
}

function shown(object, root) {
  for (let at = object; at; at = at.parent) {
    if (!at.visible) return false;
    if (at === root) return true;
  }
  return false;
}

const sameMatrix = (a, b) => {
  for (let i = 0; i < 16; i++) if (a[i] !== b[i]) return false;
  return true;
};

// 部屋の内側の箱、面、壁の開口部を、root の座標で求める。親が回っていれば箱が部屋より広くなるため、中身は外さない
function measure(room) {
  const { position: [x, y, z], size: [width, depth], height, parent, faces } = room;
  parent.updateWorldMatrix(true, false);
  const { elements } = parent.matrixWorld;
  const local = new THREE.Box3(new THREE.Vector3(x - width / 2, y, z - depth / 2), new THREE.Vector3(x + width / 2, y + height, z + depth / 2));
  const sides = [], holes = [];
  for (const [name, axis, sign] of [...Object.entries(SIDES).map(([side, { x: dx, z: dz }]) => [side, dx ? 'x' : 'z', dx || dz]), ['floor', 'y', -1], ['ceiling', 'y', 1]]) {
    const face = local.clone(), mesh = faces[name];
    if (sign > 0) face.min[axis] = face.max[axis];
    else face.max[axis] = face.min[axis];
    sides.push({ mesh, box: face.applyMatrix4(parent.matrixWorld) });
    if (!mesh?.userData.openings) continue;
    const { width: long, depth: thick } = mesh.userData.panel;
    mesh.updateWorldMatrix(true, false);
    for (const { left, right, bottom, top } of mesh.userData.openings)
      holes.push({ mesh, box: new THREE.Box3(new THREE.Vector3(left - long / 2, bottom, -thick / 2), new THREE.Vector3(right - long / 2, top, thick / 2)).applyMatrix4(mesh.matrixWorld) });
  }
  const turned = [1, 2, 4, 6, 8, 9].some((i) => Math.abs(elements[i]) > 1e-6);
  return { room, turned, elements: [...elements], box: local.applyMatrix4(parent.matrixWorld), sides, holes, meshes: [] };
}

export function createRoomCulling({ root }) {
  let places = []; // measure() の結果
  let meshes = []; // 外す候補 { mesh, elements, version, place }
  let wait = 0, turn = 0;
  const box = new THREE.Box3(), corner = new THREE.Vector4(), matrix = new THREE.Matrix4(), eye = new THREE.Vector3(), point = new THREE.Vector3(), size = new THREE.Vector3();

  function scan() {
    wait = RESCAN;
    const before = new Map(meshes.map((entry) => [entry.mesh, entry])), old = new Map(places.map((place) => [place.room, place]));
    let changed = false;
    places = [];
    meshes = [];
    root.traverse((node) => {
      for (const room of registered.get(node) ?? []) {
        const place = old.get(room);
        node.updateWorldMatrix(true, false);
        const same = place && sameMatrix(place.elements, node.matrixWorld.elements);
        if (!same) changed = true;
        places.push(same ? place : measure(room));
        old.delete(room);
      }
      if (!node.isMesh || node.isSkinnedMesh || !node.frustumCulled || !node.geometry?.attributes?.position || node.morphTargetInfluences?.length || node.layers.mask === BATCHED) return;
      meshes.push(before.get(node) ?? { mesh: node, elements: null, version: null, place: null });
    });
    if (changed || old.size > 0) for (const entry of meshes) entry.elements = null;
  }

  // 全体が収まる、ただ1つの部屋
  function placeOf({ geometry, isInstancedMesh, boundingBox, matrixWorld }) {
    if (!isInstancedMesh && !geometry.boundingBox) geometry.computeBoundingBox();
    box.copy(isInstancedMesh ? boundingBox : geometry.boundingBox).applyMatrix4(matrixWorld);
    if (box.isEmpty()) return null;
    const found = places.filter((place) => !place.turned && shown(place.room.parent, root) &&
      box.min.x > place.box.min.x - EDGE && box.min.y > place.box.min.y - EDGE && box.min.z > place.box.min.z - EDGE &&
      box.max.x < place.box.max.x + EDGE && box.max.y < place.box.max.y + EDGE && box.max.z < place.box.max.z + EDGE);
    return found.length === 1 ? found[0] : null;
  }
  // 動いた物は調べ直す。作った後に形の変わる物は、大きさが分からないため外さない
  function refresh(entry) {
    const { mesh } = entry, version = mesh.geometry.attributes.position.version + (mesh.instanceMatrix?.version ?? 0);
    if (entry.version === null) {
      entry.version = version;
      if (mesh.isInstancedMesh && !mesh.boundingBox) mesh.computeBoundingBox();
    }
    if (entry.version !== version) return null;
    if (!entry.elements || !sameMatrix(entry.elements, mesh.matrixWorld.elements)) {
      entry.elements = [...mesh.matrixWorld.elements];
      entry.place = placeOf(mesh);
    }
    return entry.place;
  }

  // 開口部が画面に占める範囲 [左, 下, 右, 上]。カメラの面をまたぐ場合は、元の範囲のまま。見えなければ null
  function project(hole, [x0, y0, x1, y1]) {
    let left = Infinity, low = Infinity, right = -Infinity, high = -Infinity, behind = 0;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? hole.max.x : hole.min.x, i & 2 ? hole.max.y : hole.min.y, i & 4 ? hole.max.z : hole.min.z, 1).applyMatrix4(matrix);
      if (corner.w <= 1e-3) { behind++; continue; }
      left = Math.min(left, corner.x / corner.w); right = Math.max(right, corner.x / corner.w);
      low = Math.min(low, corner.y / corner.w); high = Math.max(high, corner.y / corner.w);
    }
    if (behind === 8) return null;
    if (behind > 0) return [x0, y0, x1, y1];
    const view = [Math.max(left, x0), Math.max(low, y0), Math.min(right, x1), Math.min(high, y1)];
    return view[0] <= view[2] && view[1] <= view[3] ? view : null;
  }

  // 開口部と、つながる部屋。外へ続く開口部は joined に null を含む
  function openings(list) {
    const solid = (mesh) => Boolean(mesh) && mesh.layers.mask !== 0 && shown(mesh, root);
    const found = [], walls = new Set();
    for (const { room, sides, holes } of list) {
      const own = holes.filter(({ mesh }) => !walls.has(mesh));
      for (const { mesh } of own) walls.add(mesh); // 共有する壁は、1度だけ数える
      for (const { box: hole } of [...own, ...sides.filter(({ mesh }) => !solid(mesh))]) {
        hole.getSize(size);
        const axis = size.x <= size.y && size.x <= size.z ? 'x' : size.y <= size.z ? 'y' : 'z';
        // 面の向こう側だけを探す。横に並ぶ部屋は、つながっていない
        box.copy(hole).expandByScalar(-0.01);
        box.min[axis] = hole.min[axis] - NEAR;
        box.max[axis] = hole.max[axis] + NEAR;
        const joined = list.filter((other) => other.box.intersectsBox(box));
        if ([-1, 1].some((sign) => {
          hole.getCenter(point)[axis] += sign * (room.thickness + 0.1);
          return !list.some((other) => other.box.containsPoint(point));
        })) joined.push(null);
        found.push({ hole, joined });
      }
    }
    return found;
  }

  // カメラから見通せる部屋。判断できなければ null
  function visible(camera) {
    if (!camera.isPerspectiveCamera || camera.isArrayCamera) return null;
    const list = places.filter(({ room }) => shown(room.parent, root));
    eye.setFromMatrixPosition(camera.matrixWorld);
    const queue = list.filter((place) => place.box.containsPoint(eye)).map((place) => ({ at: place, view: FULL, path: [place] }));
    if (queue.length === 0) return null;
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const doors = openings(list), seen = new Set();
    for (let steps = 0; queue.length > 0; steps++) {
      if (steps > MAX_STEPS) return null;
      const { at, view, path } = queue.pop();
      seen.add(at);
      for (const { hole, joined } of doors) {
        const next = joined.includes(at) && project(hole, view);
        if (next) for (const other of joined) if (!path.includes(other)) queue.push({ at: other, view: next, path: [...path, other] });
      }
    }
    return seen;
  }

  // 描画の間だけ外す。鏡などのために描画が入れ子になるため、外した物を重ねて覚える
  const stack = [];
  let hidden = 0;
  const before = root.onBeforeRender, after = root.onAfterRender;
  function restore() {
    for (const [mesh, mask] of stack.pop().reverse()) mesh.layers.mask = mask;
  }
  root.onBeforeRender = function onBeforeRender(...args) {
    before.apply(this, args);
    const [, , camera] = args, masks = [];
    if (stack.length === 0 && wait-- <= 0) scan();
    if (stack.length > 0) for (const [mesh, mask] of stack.at(-1)) { masks.push([mesh, 0]); mesh.layers.mask = mask; }
    stack.push(masks);
    const seen = places.length > 1 ? visible(camera) : null;
    hidden = 0;
    if (!seen) return;
    turn = (turn + 1) % SHARES;
    for (let i = 0; i < meshes.length; i++) {
      const entry = meshes[i];
      // 見える所にある物は、時々調べればよい。遅れても、しばらく余分に描くだけで、消えることはない
      if (entry.elements && (!entry.place || seen.has(entry.place)) && i % SHARES !== turn) continue;
      const { mesh } = entry, { mask } = mesh.layers;
      if (mask === 0 || mask === BATCHED) continue;
      const place = refresh(entry);
      if (!place || seen.has(place)) continue;
      masks.push([mesh, mask]);
      mesh.layers.mask = 0;
      hidden++;
    }
  };
  root.onAfterRender = function onAfterRender(...args) {
    restore();
    after.apply(this, args);
  };

  return {
    // 組になる部屋が変わる物をまとめないための、部屋の番号。どの部屋にも収まらなければ -1
    zoneOf(mesh) {
      if (places.length === 0) scan();
      return places.indexOf(refresh({ mesh, elements: null, version: null, place: null }));
    },
    // フレームの始めに呼ぶ。描画がエラーで途切れても、外した物を残さない
    settle() { while (stack.length > 0) restore(); },
    stats: () => ({ rooms: places.length, hidden }),
    dispose() {
      while (stack.length > 0) restore();
      root.onBeforeRender = before;
      root.onAfterRender = after;
    }
  };
}
