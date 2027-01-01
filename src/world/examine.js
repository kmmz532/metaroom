// 物を手に取り、目の前に持ち上げて見る（interact の examine: true）。紙・鍵・写真・モデルなど、形を問わない。
// 元の物は隠し、写しを自分の画面にだけ出す。toggle() で戻す。取った場所から離れても戻る。
import * as THREE from 'three';

const DISTANCE = 0.45; // 目から物まで（m）
const FILL = 0.78; // 画面の高さ・幅のうち、平たい物が占める割合
const SOLID_FILL = 0.45; // 立体が占める割合
const TILT = new THREE.Euler(0.35, -0.55, 0); // 立体は、形が分かるよう斜めに向ける
const LEAVE = 1.2; // 取った場所からこれだけ離れると戻す（m）
const THIN = 0.35; // 最も薄い辺が次の辺のこの割合より短ければ、平たい物として広い面を向ける

// 自分の座標での大きさ。子の向きと大きさも含める
function localBounds(object) {
  object.updateWorldMatrix(true, true);
  const inverse = object.matrixWorld.clone().invert();
  const bounds = new THREE.Box3();
  object.traverse((node) => {
    if (!node.isMesh || !node.geometry) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    bounds.union(node.geometry.boundingBox.clone().applyMatrix4(node.matrixWorld.clone().premultiply(inverse)));
  });
  return bounds;
}

function thinAxis(size) {
  const [thin, middle] = ['x', 'y', 'z'].sort((a, b) => size[a] - size[b]);
  return size[thin] <= size[middle] * THIN ? thin : null;
}

// 見る人へ向ける回転。平たい物は広い面（寝かせた物は上の面）、それ以外は正面（+Z）を斜めに向ける
export function facingOf(size) {
  const thin = thinAxis(size);
  const rotation = new THREE.Quaternion();
  if (!thin) return rotation.setFromEuler(TILT);
  if (thin === 'z') return rotation;
  return thin === 'y'
    ? rotation.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)
    : rotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
}

// 暗い部屋でも見え、壁に隠れない素材
function brighten(source) {
  const material = source.clone();
  material.transparent = true; // ほかの物の後に描く
  if (material.emissive && !material.emissiveMap && material.emissive.getHex() === 0) {
    material.emissive.copy(material.color);
    material.emissiveMap = material.map;
    material.emissiveIntensity = material.map ? 0.55 : 0.3;
  }
  return material;
}

export function createExamine(object, { scene, camera, hooks, avatar = () => null, invalidate = () => {} }) {
  const target = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3() };
  const offset = new THREE.Vector3();
  let held = null;

  function follow(dt) {
    const { root, size, fill, facing, body } = held;
    const player = avatar();
    if (player && body && player.position.distanceTo(body) > LEAVE) return putBack();
    camera.updateWorldMatrix(true, false);
    camera.matrixWorld.decompose(target.position, target.quaternion, target.scale);
    const view = 2 * DISTANCE * Math.tan(THREE.MathUtils.degToRad(camera.fov ?? 60) / 2);
    const scale = Math.min((view * fill) / size.y, (view * (camera.aspect || 1) * fill) / size.x);
    // 厚みのある物は、手前の面が目に近づきすぎないよう奥へ下げる
    target.position.add(offset.set(0, 0, -DISTANCE - (size.z * scale) / 2).applyQuaternion(target.quaternion));
    target.quaternion.multiply(facing);
    if (root.position.distanceTo(target.position) < 1e-4 && root.quaternion.angleTo(target.quaternion) < 1e-3 && Math.abs(root.scale.x - scale) < 1e-3) return;
    const rate = 1 - Math.exp(-(Number.isFinite(dt) ? Math.min(dt, 0.1) : 0.016) * 16);
    root.position.lerp(target.position, rate);
    root.quaternion.slerp(target.quaternion, rate);
    root.scale.setScalar(THREE.MathUtils.lerp(root.scale.x, scale, rate));
    invalidate();
  }

  function pickUp() {
    if (held) return;
    const bounds = localBounds(object);
    if (bounds.isEmpty()) return;
    const root = new THREE.Group();
    root.name = 'examined-object';
    root.userData.floating = true;
    object.matrixWorld.decompose(root.position, root.quaternion, root.scale);
    const copy = object.clone(true);
    copy.position.copy(bounds.getCenter(new THREE.Vector3())).negate();
    copy.rotation.set(0, 0, 0);
    copy.scale.set(1, 1, 1);
    copy.matrixAutoUpdate = true;
    root.add(copy);
    const materials = [];
    let first = true;
    copy.traverse((node) => {
      node.layers.set(0);
      if (!node.isMesh) return;
      const own = [node.material].flat().map(brighten);
      materials.push(...own);
      Object.assign(node, { material: Array.isArray(node.material) ? own : own[0], renderOrder: first ? 1000 : 1001, frustumCulled: false, castShadow: false, receiveShadow: false });
      if (first) node.onBeforeRender = (renderer) => renderer.clearDepth();
      first = false;
    });
    const original = bounds.getSize(new THREE.Vector3());
    const facing = facingOf(original);
    const fill = thinAxis(original) ? FILL : SOLID_FILL;
    // 見る人から見た大きさ
    const size = bounds.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(facing)).getSize(new THREE.Vector3());
    size.max(offset.setScalar(1e-3));
    held = { root, size, fill, facing, materials, body: avatar()?.position.clone() ?? null, off: hooks.on('frame', follow, { active: () => held !== null }) };
    object.visible = false;
    scene.add(root);
    invalidate();
  }

  function putBack() {
    if (!held) return;
    held.off();
    held.root.removeFromParent();
    for (const material of held.materials) material.dispose();
    held = null;
    object.visible = true;
    invalidate();
  }

  return { get active() { return held !== null; }, toggle: () => (held ? putBack() : pickUp()), putBack };
}
