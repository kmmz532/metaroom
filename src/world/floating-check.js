import * as THREE from 'three';
import { partLabel } from './part-label.js';

// 何にも触れずに宙に浮いた物を探す。[{ kind: 'float', at, size, what: [物] }] を返す。
// 物を囲む箱どうしの接触をたどり、最も大きいまとまり（床・壁とつながった物）に届かないものを報告する。
// 離れた区域を隠す作品のために、隠れている床や地面に載った物は報告しない。
// 意図して浮かせる物は userData.floating = true とし、その中も含めて除く。参加者が持っている物（ObjectView の object.following）も除く。
const TOUCH = 0.03; // この距離までは触れているとみなす（m）
const FLOOR_SIZE = 2; // 幅と奥行きがこれ以上のまとまりは、床のある部屋や台とみなす（m）
const FLOOR_GAP = 0.5; // 床のあるまとまりは、下の面からこの高さまでは浮いているとしない（m）
const FLOOR_THICKNESS = 0.3; // 床とみなす板の厚さの上限（m）
const MIN_SIZE = 0.05; // これより小さい物は報告しない（m）

export function findFloating(scene, { skip } = {}) {
  scene.updateMatrixWorld(true);
  const items = [];
  (function walk(object, hidden) {
    hidden ||= !object.visible;
    if (object === skip || object.userData.floating || object.object?.following || object.type.includes('Helper')) return;
    const { material, geometry } = object;
    const materials = Array.isArray(material) ? material : [material];
    // 空などの内側を向いた物と、文字や光のような透けた物は対象外
    if (object.isMesh && !object.isSkinnedMesh && geometry?.attributes.position &&
      materials.every((each) => each && each.visible !== false && !each.transparent && each.side !== THREE.BackSide)) {
      const owner = object.isInstancedMesh || object.isBatchedMesh ? object : geometry;
      if (!owner.boundingBox) owner.computeBoundingBox();
      const box = owner.boundingBox.clone().applyMatrix4(object.matrixWorld);
      const isGround = box.max.x - box.min.x >= FLOOR_SIZE && box.max.z - box.min.z >= FLOOR_SIZE;
      if (!box.isEmpty() && (!hidden || isGround)) items.push({ object, box, hidden, group: null });
    }
    for (const child of object.children) walk(child, hidden);
  })(scene, false);

  items.sort((a, b) => a.box.min.x - b.box.min.x);
  const rootOf = (item) => { while (item.group) item = item.group; return item; };
  const grown = new THREE.Box3();
  for (let i = 0; i < items.length; i++) {
    grown.copy(items[i].box).expandByScalar(TOUCH);
    for (let j = i + 1; j < items.length && items[j].box.min.x <= grown.max.x; j++) {
      if (!grown.intersectsBox(items[j].box)) continue;
      const [a, b] = [rootOf(items[i]), rootOf(items[j])];
      if (a !== b) b.group = a;
    }
  }
  const parts = new Map();
  for (const item of items) {
    const root = rootOf(item);
    const part = parts.get(root) ?? { box: new THREE.Box3(), what: [], hidden: false };
    part.hidden ||= item.hidden;
    part.box.union(item.box);
    part.what.push(item.object);
    parts.set(root, part);
  }
  const size = new THREE.Vector3();
  const measured = [...parts.values()].map(({ box, what, hidden }) => ({ box, what, hidden, size: box.getSize(size).length() }))
    .sort((a, b) => b.size - a.size);
  // 地面より少し高い床は、下に面があれば浮いていない
  const onGround = ({ box, what }) => box.max.x - box.min.x >= FLOOR_SIZE && box.max.z - box.min.z >= FLOOR_SIZE &&
    items.some(({ object, box: below }) => below.max.y <= box.min.y && below.max.y >= box.min.y - FLOOR_GAP &&
      below.min.x < box.max.x && below.max.x > box.min.x && below.min.z < box.max.z && below.max.z > box.min.z && !what.includes(object));
  // 床の上に物が載っているまとまりは、離れた建物や部屋であり、浮いた物ではない
  const boxes = new Map(items.map(({ object, box }) => [object, box]));
  const isPlace = ({ what }) => what.some((object) => {
    const { min, max } = boxes.get(object);
    return max.x - min.x >= FLOOR_SIZE && max.z - min.z >= FLOOR_SIZE && max.y - min.y <= FLOOR_THICKNESS &&
      what.some((other) => boxes.get(other).max.y > max.y + FLOOR_THICKNESS && boxes.get(other).min.y <= max.y + TOUCH);
  });
  return measured.slice(1).filter((part) => part.size >= MIN_SIZE && !part.hidden && !onGround(part) && !isPlace(part)).map(({ box, what, size: length }) => ({
    kind: 'float', at: box.getCenter(size).toArray().map((v) => +v.toFixed(3)), size: +length.toFixed(3),
    what: what.slice(0, 3).map(partLabel)
  }));
}
