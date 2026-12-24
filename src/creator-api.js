// 制作者向けの小さなAPI。Three.js を直接触らなくても、物を置ける。
//
//   app.addBox({ position: [0, 0.5, -3], color: 0x39d5ff })
//     箱を置く。既定で当たり判定付き（上に乗れる）。戻り値は THREE.Mesh で、
//     mesh.dispose() で消せる（当たり判定も一緒に外れる）
//   app.addSphere({ radius: 0.5, position: [2, 0.5, -3], color: '#ff8800' })
//   app.addCylinder({ radius: 0.4, height: 1.2, position: [-2, 0.6, -3] })
//   app.addFloor({ size: [10, 10], color: 0x334155 })
//     床の板（当たり判定なし。地面そのものは y=0 にある）
//   app.addCollider(mesh, { top: true, margin: 0, follow: false })
//     自分で作った物に当たり判定を付ける。戻り値の remove() で外せる。
//     フック player:colliders を毎回書かなくてよい
//
// 音は audio プラグインの playSfx に一本化した（host.plugins.get('audio').playSfx(name, { volume, shared, at })）。
// プラグインの context からも同じものが使える（context.addBox 等）。
// 細かい見た目が要る場合は今までどおり THREE を直接使ってよい。ここは入口を短くするためのもの。
import * as THREE from 'three';
import { colliderFromObject } from './world/collider.js';

const SHAPE_KEYS = new Set([
  'size', 'width', 'height', 'depth', 'radius', 'radiusTop', 'radiusBottom',
  'position', 'rotationY', 'color', 'opacity', 'name', 'parent', 'collider',
  'castShadow', 'receiveShadow'
]);

function checkKeys(api, options, allowed) {
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new Error(`${api}: オプションはオブジェクトで指定してください`);
  const unknown = Object.keys(options).filter((key) => !allowed.has(key));
  if (unknown.length)
    throw new Error(`${api}: 知らないオプション ${unknown.join('・')}（使えるのは ${[...allowed].join('・')}）`);
}

function positive(api, name, value) {
  if (!Number.isFinite(value) || value <= 0)
    throw new Error(`${api}: ${name} は正の数で指定してください（${value}）`);
  return value;
}

// [x, y, z]・{ x, y, z }・THREE.Vector3 のどれでも受ける。省略した軸は既定値。
function positionOf(api, position, fallback) {
  if (position === undefined) return [...fallback];
  const values = Array.isArray(position)
    ? position
    : [position?.x, position?.y, position?.z];
  return values.map((value, i) => {
    if (value === undefined) return fallback[i];
    if (!Number.isFinite(value)) throw new Error(`${api}: position は [x, y, z] の数で指定してください`);
    return value;
  });
}

function sizeOf(api, options, fallback) {
  const { size } = options;
  let values;
  if (size === undefined) values = [options.width, options.height, options.depth];
  else if (typeof size === 'number') values = [size, size, size];
  else if (Array.isArray(size)) values = size;
  else values = [size?.width, size?.height, size?.depth];
  return values.map((value, i) => positive(api, 'size', value ?? fallback[i]));
}

export function createCreatorApi({ scene, hooks, invalidate = () => {} } = {}) {
  if (!scene?.add) throw new Error('createCreatorApi: scene が必要です');
  if (!hooks?.filter || !hooks?.on || !hooks?.emit) throw new Error('createCreatorApi: hooks が必要です');

  // ---- 当たり判定 ----
  function addCollider(object, { top = true, margin = 0, follow = false } = {}) {
    const collider = colliderFromObject(object, { top, margin, follow });
    const off = hooks.filter('player:colliders', (list) => [...list, collider]);
    let removed = false;
    return {
      collider,
      remove() {
        if (removed) return false;
        removed = true;
        off();
        invalidate();
        return true;
      }
    };
  }

  // ---- 物を置く ----
  function place(api, geometry, options, defaultPosition, defaultCollider = true) {
    checkKeys(api, options, SHAPE_KEYS);
    const {
      rotationY = 0, color = 0x9ca3af, opacity = 1, name, parent = scene,
      collider = defaultCollider, castShadow = true, receiveShadow = true
    } = options;
    if (!parent?.add) throw new Error(`${api}: parent は THREE の Group / Scene で指定してください`);
    if (!Number.isFinite(rotationY)) throw new Error(`${api}: rotationY は数で指定してください`);
    if (!(opacity >= 0 && opacity <= 1)) throw new Error(`${api}: opacity は 0〜1 で指定してください`);
    const material = new THREE.MeshStandardMaterial({
      color, roughness: 0.8, metalness: 0,
      ...(opacity < 1 ? { transparent: true, opacity } : {})
    });
    const mesh = new THREE.Mesh(geometry, material);
    if (name !== undefined) mesh.name = String(name);
    mesh.position.set(...positionOf(api, options.position, defaultPosition));
    mesh.rotation.y = rotationY;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    parent.add(mesh);
    // 当たり判定は置いた後の姿勢で測る。collider: { top: false, margin, follow } でも指定できる
    const handle = collider ? addCollider(mesh, collider === true ? {} : collider) : null;
    mesh.collider = handle?.collider ?? null;
    let disposed = false;
    mesh.dispose = () => {
      if (disposed) return false;
      disposed = true;
      handle?.remove();
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      invalidate();
      return true;
    };
    invalidate();
    return mesh;
  }

  const addBox = (options = {}) => {
    const [width, height, depth] = sizeOf('addBox', options, [1, 1, 1]);
    return place('addBox', new THREE.BoxGeometry(width, height, depth), options, [0, height / 2, -3]);
  };

  const addSphere = (options = {}) => {
    checkKeys('addSphere', options, SHAPE_KEYS);
    const radius = positive('addSphere', 'radius', options.radius ?? 0.5);
    return place('addSphere', new THREE.SphereGeometry(radius, 32, 24), options, [0, radius, -3]);
  };

  const addCylinder = (options = {}) => {
    checkKeys('addCylinder', options, SHAPE_KEYS);
    const radius = options.radius ?? 0.5;
    const radiusTop = positive('addCylinder', 'radiusTop', options.radiusTop ?? radius);
    const radiusBottom = positive('addCylinder', 'radiusBottom', options.radiusBottom ?? radius);
    const height = positive('addCylinder', 'height', options.height ?? 1);
    return place(
      'addCylinder',
      new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 32),
      options,
      [0, height / 2, -3]
    );
  };

  const addFloor = (options = {}) => {
    checkKeys('addFloor', options, SHAPE_KEYS);
    // 床に高さはないため、[幅, 奥行き] でも指定できる
    const { size } = options;
    const flat = Array.isArray(size) && size.length === 2 ? { size: [size[0], 1, size[1]] } : options;
    const [width, , depth] = sizeOf('addFloor', flat, [10, 1, 10]);
    const mesh = place('addFloor', new THREE.PlaneGeometry(width, depth), options, [0, 0, 0], false);
    mesh.rotation.x = -Math.PI / 2;
    mesh.castShadow = false;
    return mesh;
  };

  return { addBox, addSphere, addCylinder, addFloor, addCollider };
}
