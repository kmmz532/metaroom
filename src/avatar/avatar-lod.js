// ほかの参加者のアバターの処理を、見え方に応じて減らす。
//
// createAvatarLod(camera): 姿勢・表情・揺れものの更新の間隔を決める。画面に大きく写るアバターは毎フレーム、
//   小さく写るものは大きさの2乗に反比例する間隔で、画面の外にいるものは毎秒4回だけ更新する
//   （de Heras Ciechomski et al., "Reviving the Roman Odeon of Aphrodisias", VSMM 2005 の、
//   距離の2乗に比例して更新の間隔を延ばす方法にならう）。位置と向きは、間引かずに呼び出し側で毎フレーム動かす
// setAvatarBounds(ref): 画面の外にいるアバターを描画しないよう、姿勢によらず体を覆う球をメッシュに設定する
import * as THREE from 'three';

const FULL_RATE_SIZE = 0.35; // 画面の高さに対する身長の割合がこの値以上なら、毎フレーム更新する
const BASE_INTERVAL = 1 / 60;
const MAX_VISIBLE_INTERVAL = 1 / 10;
const HIDDEN_INTERVAL = 1 / 4;
const MARGIN = 0.5; // 画面に入る直前から更新するための余裕（m）

// 体を覆う球の半径。伏せる・腕を伸ばす姿勢も含む
const boundsRadius = (height) => Math.max(1, height * 1.25);

// 写る大きさ（画面の高さに対する割合）から、更新の間隔（秒）を求める。0 は毎フレーム
export function updateInterval(size) {
  if (size >= FULL_RATE_SIZE) return 0;
  return Math.min(MAX_VISIBLE_INTERVAL, BASE_INTERVAL * (FULL_RATE_SIZE / Math.max(size, 1e-3)) ** 2);
}

export function createAvatarLod(camera) {
  const frustum = new THREE.Frustum();
  const matrix = new THREE.Matrix4();
  const eye = new THREE.Vector3();
  const sphere = new THREE.Sphere();
  const states = new WeakMap(); // アバター（ref）→ { elapsed, seen }
  return {
    // 毎フレーム、due の前に呼ぶ。カメラは直前のフレームの位置を使う
    begin() {
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(matrix);
      eye.setFromMatrixPosition(camera.matrixWorld);
    },
    // このフレームで更新するなら、前回の更新からの経過時間（秒）を返す。更新しないなら 0 を返す
    due(ref, dt, { position, height, visible = true, force = false }) {
      let state = states.get(ref);
      if (!state) states.set(ref, (state = { elapsed: 0, seen: false }));
      state.elapsed += dt;
      sphere.center.copy(position);
      sphere.center.y += height / 2;
      sphere.radius = boundsRadius(height) + MARGIN;
      const seen = visible && frustum.intersectsSphere(sphere);
      // 画面に入ったフレームでは、古い姿勢が見えないようすぐに更新する
      const appeared = seen && !state.seen;
      state.seen = seen;
      const distance = Math.max(0.1, eye.distanceTo(sphere.center));
      // projectionMatrix の [5] は 1 / tan(垂直視野角 / 2)（ズームを含む）
      const size = (height * camera.projectionMatrix.elements[5]) / (2 * distance);
      const interval = seen ? updateInterval(size) : HIDDEN_INTERVAL;
      // フレームの時間の揺れで1フレーム余分に待たないよう、わずかに早めに更新する
      if (!appeared && !force && state.elapsed < interval - 0.002) return 0;
      const elapsed = state.elapsed;
      state.elapsed = 0;
      return elapsed;
    }
  };
}

function underBone(object, root) {
  for (let node = object.parent; node && node !== root; node = node.parent) if (node.isBone) return true;
  return false;
}

// 頂点から求める球は、ボーンを動かすと体を覆わなくなるため使わない。
// ボーンの子にあるメッシュは、球も一緒に動いて体から外れるため、対象にしない（常に描画する）
export function setAvatarBounds({ root, actor = root, height }) {
  actor.updateMatrixWorld(true);
  const center = new THREE.Vector3(0, height / 2, 0).applyMatrix4(actor.matrixWorld);
  const inverse = new THREE.Matrix4();
  root.traverse((mesh) => {
    if (!mesh.isSkinnedMesh || mesh.bindMode !== THREE.AttachedBindMode || underBone(mesh, root)) return;
    const scale = mesh.matrixWorld.getMaxScaleOnAxis();
    if (!(scale > 0)) return;
    mesh.boundingSphere = new THREE.Sphere(
      center.clone().applyMatrix4(inverse.copy(mesh.matrixWorld).invert()),
      boundsRadius(height) / scale
    );
    mesh.frustumCulled = true;
  });
}
