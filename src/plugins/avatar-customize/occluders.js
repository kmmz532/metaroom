// カスタマイズ中のアバターより手前にある家具・ほかのアバターを隠す。
// 髪だけ・服だけのように一部が残らないよう、メッシュではなく物全体を単位にする。
import * as THREE from 'three';

const INTERVAL = 500;
const MAX_RADIUS = 3; // 床・壁全体のような大きなものは隠さない
const UNIT_RADIUS = 1.5; // 1つの物とみなす大きさ（標準的なアバターが収まる）

const contains = (parent, node) => {
  for (let at = node; at; at = at.parent) if (at === parent) return true;
  return false;
};
const boundsOf = (root) => {
  const box = new THREE.Box3(), part = new THREE.Sphere(), partBox = new THREE.Box3();
  root.traverse((object) => {
    if (!object.isMesh || !object.geometry) return;
    if (!object.geometry.boundingSphere) object.geometry.computeBoundingSphere();
    box.union(part.copy(object.geometry.boundingSphere).applyMatrix4(object.matrixWorld).getBoundingBox(partBox));
  });
  return box.getBoundingSphere(new THREE.Sphere());
};
// mesh を含む物の最上位。target を含む親と、まとまりとして大きすぎる親の手前で止める
export function occluderUnit(mesh, target) {
  let unit = mesh;
  while (unit.parent?.parent && !contains(unit.parent, target) && boundsOf(unit.parent).radius <= UNIT_RADIUS) unit = unit.parent;
  return unit;
}

// target(): 見せるアバター。visible はほかの処理が毎フレーム書き換えることがあるため、layers で隠す
export function hideOccluders({ camera, target }) {
  const hidden = new Map(); // Object3D → 元の layers.mask
  const sphere = new THREE.Sphere(), centre = new THREE.Vector3(), ray = new THREE.Ray();
  function update() {
    const root = target();
    const next = new Set();
    if (root) {
      let scene = root;
      while (scene.parent) scene = scene.parent;
      new THREE.Box3().setFromObject(root).getCenter(centre);
      const distance = camera.position.distanceTo(centre);
      ray.set(camera.position, centre.clone().sub(camera.position).normalize());
      const blocks = (object) => {
        if (!object.geometry.boundingSphere) object.geometry.computeBoundingSphere();
        sphere.copy(object.geometry.boundingSphere).applyMatrix4(object.matrixWorld);
        const along = sphere.center.clone().sub(ray.origin).dot(ray.direction);
        return sphere.radius <= MAX_RADIUS && along > -sphere.radius && along < distance - 0.3 && ray.intersectsSphere(sphere);
      };
      const visit = (object) => {
        if (!object.visible || object === root || next.has(object)) return;
        if (object.isMesh && object.geometry && blocks(object))
          occluderUnit(object, root).traverse((part) => { if (!part.isLight) next.add(part); });
        for (const child of object.children) visit(child);
      };
      visit(scene);
    }
    for (const [object, mask] of hidden) if (!next.has(object)) {
      object.layers.mask = mask;
      hidden.delete(object);
    }
    for (const object of next) if (!hidden.has(object)) {
      hidden.set(object, object.layers.mask);
      object.layers.mask = 0;
    }
  }
  update();
  const timer = setInterval(update, INTERVAL);
  return {
    update,
    dispose() {
      clearInterval(timer);
      for (const [object, mask] of hidden) object.layers.mask = mask;
      hidden.clear();
    }
  };
}
