// 場面の行列の計算を、位置・向き・大きさ・親が変わった物と、その中だけにする。
// three.js は、matrixAutoUpdate の物の行列を毎フレーム作り直し、その中の物もすべて掛け直す。動かない物が多い場面では、この計算が目立つ。
// 結果は three.js と同じになる。updateMatrixWorld を独自に持つ物（SkinnedMesh・Camera など）と、その中は、元の計算に任せる
import * as THREE from 'three';

const PLACEMENT = Symbol('placement'); // 物に直接持たせる。WeakMap を引くと、数千個では計算し直すのと同じだけかかる
const original = THREE.Object3D.prototype.updateMatrixWorld;

// 最後に計算したときの値
class Placement {
  parent = null;
  above = -1; // 計算に使った、親の world
  world = 0; // matrixWorld を計算し直した回数
  result = new THREE.Matrix4(); // 計算した matrixWorld
  px = NaN; py = 0; pz = 0; // NaN は、どの値とも等しくならない
  qx = 0; qy = 0; qz = 0; qw = 0;
  sx = 0; sy = 0; sz = 0;
  same({ position: p, quaternion: q, scale: s }) {
    return this.px === p.x && this.py === p.y && this.pz === p.z &&
      this.qx === q.x && this.qy === q.y && this.qz === q.z && this.qw === q.w && this.sx === s.x && this.sy === s.y && this.sz === s.z;
  }
  copy({ position: p, quaternion: q, scale: s }) {
    this.px = p.x; this.py = p.y; this.pz = p.z;
    this.qx = q.x; this.qy = q.y; this.qz = q.z; this.qw = q.w;
    this.sx = s.x; this.sy = s.y; this.sz = s.z;
  }
}

// root.updateMatrixWorld を差し替える。戻り値で元に戻す
export function trackMatrixUpdates(root) {
  if (root.updateMatrixWorld !== original) return () => {};

  function update(node, above, force) {
    let place = node[PLACEMENT];
    if (!place) node[PLACEMENT] = place = new Placement();
    // updateWorldMatrix() は、値が同じでも matrixWorldNeedsUpdate を立てる。自動の物では印だけで判断せず、値を比べる
    let changed = force;
    if (!node.matrixAutoUpdate) {
      changed ||= node.matrixWorldNeedsUpdate;
      place.px = NaN; // 自動の計算に戻ったときに、作り直す
    } else if (!place.same(node)) {
      node.updateMatrix();
      place.copy(node);
      changed = true;
    } else if (node.matrixWorldNeedsUpdate && !place.result.equals(node.matrixWorld)) {
      // 位置を一時的に変えた間に updateWorldMatrix() が呼ばれると、値は元のままでも、行列は途中の位置になっている
      node.updateMatrix();
      changed = true;
    }
    node.matrixWorldNeedsUpdate = false;
    const { parent } = node;
    if (changed || place.parent !== parent || place.above !== above) {
      if (node.matrixWorldAutoUpdate) {
        if (parent === null) node.matrixWorld.copy(node.matrix);
        else node.matrixWorld.multiplyMatrices(parent.matrixWorld, node.matrix);
      }
      place.result.copy(node.matrixWorld);
      place.parent = parent;
      place.above = above;
      place.world++;
      force = true;
    }
    const { children } = node;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child.updateMatrixWorld === original) update(child, place.world, force);
      else child.updateMatrixWorld(force);
    }
  }
  root.updateMatrixWorld = (force = false) => update(root, 0, force);
  return () => { delete root.updateMatrixWorld; };
}
