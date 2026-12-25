// 制作者向けの小さなAPI。Three.js を直接触らなくても、物を置ける。
//
// API群の入口は objects にまとめるのが推奨（app.objects / context.objects）。
// クラス形も関数形も同じ仕組みで、どちらを使ってもよい。移行の強制はない。
//
//   const box = app.objects.addBox({ position: [0, 0.5, -3], color: 0x39d5ff });
//   const bench = context.objects.addBox({ size: [1.8, 0.45, 0.6], seat: true });
//   box.dispose();
//
// クラス形では置いた物そのものが手元に残り、dispose() や setText() を
// その物へ呼べる。第1引数は app でもプラグインの context でもよい
// （app.objects / context.objects 自体を渡してもよい）。
// 自分で設計した物は継承して作れる（座席・操作・dispose はそのまま使える）。
//
//   class MyBench extends BoxObject {
//     constructor(app) {
//       super(app, { size: [1.8, 0.45, 0.6], position: [-2, 0.225, -3], seat: true });
//     }
//   }
//   const myBench = new MyBench(app);
//   const sign = new TextObject(app, 'ようこそ', { position: [0, 2, -3] });
//   const lamp = new LightObject(app, { position: [0, 3, -3] });
//
// app.addBox / context.addBox の直下の関数形もそのまま使える。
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
//   app.addBox({ interact: { verb: '開ける', run: (box) => {} } })
//     近づくと案内が出て、操作キーで run が呼ばれる。interact は関数の略記や、
//     複数の操作の配列（[{ verb: '開ける', run }, { verb: '叩く', run }]）も可。
//     自分で作った物には app.addInteractable(mesh, { verb, run })。remove() で外せる
//   app.addBox({ size: [1.8, 0.45, 0.6], seat: true })
//     上面に座れる。seat: { yaw, height, offset } で向き・座面の高さ・位置を調整できる。
//     自分で作った物には app.addSeat(mesh)。remove() で外せる
//   app.addText('ようこそ', { position: [0, 2, -3] })
//     文字の看板。戻り値の setText() で書き換え、dispose() で消せる
//   app.addLight({ position: [0, 3, -3], color: 0xffd9a0, intensity: 20 })
//     明かり（点光源）。type: 'directional' / 'ambient' も可。dispose() で消せる
//
// 音は audio プラグインの playSfx に一本化した（host.plugins.get('audio').playSfx(name, { volume, shared, at })）。
// プラグインの context からも同じものが使える（context.objects.addBox / context.addBox 等）。
// 細かい見た目が要る場合は今までどおり THREE を直接使ってよい。ここは入口を短くするためのもの。
import * as THREE from 'three';
import { colliderFromObject } from './world/collider.js';

const SHAPE_KEYS = new Set([
  'size', 'width', 'height', 'depth', 'radius', 'radiusTop', 'radiusBottom',
  'position', 'rotationY', 'color', 'opacity', 'name', 'parent', 'collider',
  'castShadow', 'receiveShadow', 'interact', 'seat'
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

export function createCreatorApi({ scene, hooks, registries, invalidate = () => {} } = {}) {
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

  // ---- 近くの操作 ----
  const INTERACT_KEYS = new Set(['verb', 'name', 'run', 'reach', 'approach', 'available']);
  let interactableCount = 0;
  function addInteractable(target, interact) {
    if (!registries?.register)
      throw new Error('addInteractable: 操作の登録先がありません（createMetaroom 経由で使ってください）');
    if (!target || (typeof target !== 'object' && typeof target !== 'function'))
      throw new Error('addInteractable: 対象の物を指定してください');
    const specs = (Array.isArray(interact) ? interact : [interact]).map((spec, i) => {
      const value = typeof spec === 'function' ? { run: spec } : spec;
      checkKeys('addInteractable', value, INTERACT_KEYS);
      const { verb = '調べる', name, run, reach, approach, available } = value;
      if (typeof run !== 'function')
        throw new Error('addInteractable: run（操作したときに呼ぶ関数）が必要です');
      if (reach !== undefined) positive('addInteractable', 'reach', reach);
      if (available !== undefined && typeof available !== 'function')
        throw new Error('addInteractable: available は関数で指定してください');
      return { verb: String(verb), name: name === undefined ? undefined : String(name), run, reach, approach, available, key: i };
    });
    if (!specs.length) throw new Error('addInteractable: 操作を1つ以上指定してください');
    const id = `creator-interactable-${++interactableCount}`;
    const off = registries.register('interactable', id, {
      action: () => specs.map((spec) => ({
        target: target.position ?? target,
        verb: spec.verb,
        name: spec.name,
        reach: spec.reach,
        approach: spec.approach,
        available: spec.available,
        ...(specs.length > 1 ? { group: id, key: spec.key } : {}),
        run: () => spec.run(target)
      }))
    });
    let removed = false;
    return {
      id,
      remove() {
        if (removed) return false;
        removed = true;
        off();
        invalidate();
        return true;
      }
    };
  }

  // ---- 座席 ----
  const SEAT_KEYS = new Set(['yaw', 'faceYaw', 'height', 'seatY', 'offset', 'approachYaw']);
  let seatCount = 0;
  function addSeat(target, options = true) {
    if (!registries?.register)
      throw new Error('addSeat: 座席の登録先がありません（createMetaroom 経由で使ってください）');
    if (!target?.position || !target?.geometry)
      throw new Error('addSeat: 対象の物（THREE.Mesh）を指定してください');
    const value = options === true ? {} : options;
    checkKeys('addSeat', value, SEAT_KEYS);
    const { yaw, faceYaw, height, seatY, offset = [0, 0], approachYaw } = value;
    if (yaw !== undefined && faceYaw !== undefined && yaw !== faceYaw)
      throw new Error('addSeat: yaw と faceYaw は同じ意味なので、どちらか一方で指定してください');
    if (height !== undefined && seatY !== undefined && height !== seatY)
      throw new Error('addSeat: height と seatY は同じ意味なので、どちらか一方で指定してください');
    const facing = faceYaw ?? yaw ?? target.rotation?.y ?? 0;
    const top = seatY ?? height;
    for (const [name, v] of [['yaw', facing], ['height', top], ['approachYaw', approachYaw]])
      if (v !== undefined && !Number.isFinite(v)) throw new Error(`addSeat: ${name} は数で指定してください`);
    if (top !== undefined && top <= 0) throw new Error('addSeat: height は正の数で指定してください');
    const off = Array.isArray(offset) ? offset : [offset?.x, offset?.z];
    if (off.length !== 2 || off.some((v) => !Number.isFinite(v)))
      throw new Error('addSeat: offset は [x, z] の数で指定してください');
    // 座面は物の上面・中心から決める。手で座標を計算しなくてよい
    target.updateWorldMatrix?.(true, false);
    const bounds = new THREE.Box3().setFromObject(target);
    const center = bounds.getCenter(new THREE.Vector3());
    const round = (v) => Math.round(v * 1e6) / 1e6;
    const seat = {
      x: round(center.x + off[0]),
      wz: round(center.z + off[1]),
      seatY: top ?? round(bounds.max.y),
      faceYaw: facing,
      ...(approachYaw !== undefined ? { approachYaw } : {})
    };
    const id = `creator-seat-${++seatCount}`;
    const offRegister = registries.register('seat', id, { seat });
    let removed = false;
    return {
      id, seat,
      remove() {
        if (removed) return false;
        removed = true;
        offRegister();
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
    let interactable = null;
    let seat = null;
    try {
      interactable = options.interact ? addInteractable(mesh, options.interact) : null;
      seat = options.seat ? addSeat(mesh, options.seat) : null;
    } catch (error) {
      seat?.remove();
      interactable?.remove();
      handle?.remove();
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      throw error;
    }
    mesh.interactable = interactable;
    mesh.seat = seat;
    let disposed = false;
    mesh.dispose = () => {
      if (disposed) return false;
      disposed = true;
      seat?.remove();
      interactable?.remove();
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


  // ---- 文字の看板 ----
  const TEXT_KEYS = new Set(['position', 'rotationY', 'width', 'height', 'color', 'background', 'fontSize', 'name', 'parent', 'interact', 'doubleSide']);
  function addText(text, options = {}) {
    checkKeys('addText', options, TEXT_KEYS);
    const width = positive('addText', 'width', options.width ?? 2);
    const height = positive('addText', 'height', options.height ?? 0.6);
    const parent = options.parent ?? scene;
    if (!parent?.add) throw new Error('addText: parent は THREE の Group / Scene で指定してください');
    if (typeof document === 'undefined')
      throw new Error('addText: ブラウザ環境で使ってください（文字を描く canvas がありません）');
    const canvas = document.createElement('canvas');
    canvas.width = 1024; canvas.height = Math.max(64, Math.round(1024 * height / width));
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: options.doubleSide === false ? THREE.FrontSide : THREE.DoubleSide });
    const geometry = new THREE.PlaneGeometry(width, height);
    const mesh = new THREE.Mesh(geometry, material);
    if (options.name !== undefined) mesh.name = String(options.name);
    mesh.position.set(...positionOf('addText', options.position, [0, 1.8, -3]));
    mesh.rotation.y = options.rotationY ?? 0;
    if (!Number.isFinite(mesh.rotation.y)) throw new Error('addText: rotationY は数で指定してください');
    const draw = (value) => {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (options.background) { ctx.fillStyle = options.background; ctx.beginPath(); ctx.roundRect(8, 8, canvas.width - 16, canvas.height - 16, 32); ctx.fill(); }
      const lines = String(value ?? '').split('\n');
      const size = options.fontSize ?? Math.min(canvas.height / (lines.length + 0.6), 160);
      ctx.font = `bold ${size}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = options.color ?? '#ffffff';
      lines.forEach((line, i) => ctx.fillText(line, canvas.width / 2, canvas.height / 2 + (i - (lines.length - 1) / 2) * size * 1.25, canvas.width - 48));
      texture.needsUpdate = true;
      mesh.text = String(value ?? '');
      invalidate();
    };
    draw(text);
    parent.add(mesh);
    let interactable = null;
    try { interactable = options.interact ? addInteractable(mesh, options.interact) : null; }
    catch (error) { mesh.removeFromParent(); geometry.dispose(); material.dispose(); texture.dispose(); throw error; }
    mesh.interactable = interactable;
    mesh.setText = draw;
    let disposed = false;
    mesh.dispose = () => {
      if (disposed) return false;
      disposed = true;
      interactable?.remove();
      mesh.removeFromParent();
      geometry.dispose(); material.dispose(); texture.dispose();
      invalidate();
      return true;
    };
    invalidate();
    return mesh;
  }

  // ---- 明かり ----
  const LIGHT_KEYS = new Set(['type', 'position', 'color', 'intensity', 'distance', 'name', 'parent']);
  function addLight(options = {}) {
    checkKeys('addLight', options, LIGHT_KEYS);
    const type = options.type ?? 'point';
    const parent = options.parent ?? scene;
    if (!parent?.add) throw new Error('addLight: parent は THREE の Group / Scene で指定してください');
    const intensity = options.intensity ?? (type === 'ambient' ? 0.6 : type === 'directional' ? 2 : 20);
    if (!Number.isFinite(intensity) || intensity < 0) throw new Error('addLight: intensity は 0 以上の数で指定してください');
    let light;
    if (type === 'point') light = new THREE.PointLight(options.color ?? 0xffffff, intensity, options.distance ?? 0);
    else if (type === 'directional') light = new THREE.DirectionalLight(options.color ?? 0xffffff, intensity);
    else if (type === 'ambient') light = new THREE.AmbientLight(options.color ?? 0xffffff, intensity);
    else throw new Error(`addLight: type は 'point'・'directional'・'ambient' のどれかです（${type}）`);
    if (options.name !== undefined) light.name = String(options.name);
    light.position.set(...positionOf('addLight', options.position, [0, 3, -3]));
    parent.add(light);
    let disposed = false;
    const disposeLight = light.dispose?.bind(light);
    light.dispose = () => {
      if (disposed) return false;
      disposed = true;
      light.removeFromParent();
      disposeLight?.();
      invalidate();
      return true;
    };
    invalidate();
    return light;
  }

  // API群をまとめた名前空間。app.objects / context.objects として出る。
  // 直下の関数形（app.addBox 等）と同じ関数なので、どちらで書いても同じ。
  const objects = Object.freeze({
    addBox, addSphere, addCylinder, addFloor, addCollider, addInteractable, addSeat, addText, addLight
  });
  return { ...objects, objects };
}

// ---- クラス形 ----
// 関数形と同じ配置・当たり判定・操作・座席の仕組みを使い、置いた物を
// クラスとして手元に残す。継承して自分で設計した物も作れる。
// app.objects 等の関数形・直下の関数形もそのまま使える（移行の強制はない）。
function createFromHost(label, host, method, ...args) {
  // app / context でも、その objects 名前空間自体でもよい
  const fn = typeof host?.[method] === 'function' ? host[method] : host?.objects?.[method];
  if (typeof fn !== 'function')
    throw new Error(`${label}: 第1引数に app かプラグインの context を渡してください`);
  return fn(...args);
}

// interact の run には、内部のメッシュではなくクラス側の物を渡す。
function withClassInteract(options, ref) {
  if (!options || typeof options !== 'object' || Array.isArray(options) || !('interact' in options))
    return options;
  const wrap = (spec) => {
    if (typeof spec === 'function') return (target) => spec(ref.current ?? target);
    if (!spec || typeof spec !== 'object' || typeof spec.run !== 'function') return spec;
    return { ...spec, run: (target) => spec.run(ref.current ?? target) };
  };
  return {
    ...options,
    interact: Array.isArray(options.interact) ? options.interact.map(wrap) : wrap(options.interact)
  };
}

export class CreatorObject {
  #object;
  #disposed = false;

  constructor(object, label = 'CreatorObject') {
    if (!object || typeof object.dispose !== 'function')
      throw new Error(`${label}: 配置された物が必要です（app か context を第1引数に渡してください）`);
    this.#object = object;
  }

  // THREE 側の実体。細かい見た目を触る場合の逃げ道。
  get object() { return this.#object; }
  get position() { return this.#object.position; }
  get name() { return this.#object.name; }
  set name(value) { this.#object.name = String(value); }
  get visible() { return this.#object.visible; }
  set visible(value) { this.#object.visible = Boolean(value); }
  get disposed() { return this.#disposed; }

  dispose() {
    if (this.#disposed) return false;
    const result = this.#object.dispose();
    this.#disposed = true;
    return result;
  }
}

export class ShapeObject extends CreatorObject {
  constructor(host, method, options, label) {
    const ref = { current: null };
    super(createFromHost(label, host, method, withClassInteract(options, ref)), label);
    ref.current = this;
  }

  get mesh() { return this.object; }
  get collider() { return this.object.collider ?? null; }
  get interactable() { return this.object.interactable ?? null; }
  get seat() { return this.object.seat ?? null; }

  setColor(color) {
    if (!this.object.material?.color?.set)
      throw new Error(`${this.constructor.name}: 色を変えられる素材がありません`);
    this.object.material.color.set(color);
    return this;
  }
}

export class BoxObject extends ShapeObject {
  constructor(host, options) { super(host, 'addBox', options, 'BoxObject'); }
}

export class SphereObject extends ShapeObject {
  constructor(host, options) { super(host, 'addSphere', options, 'SphereObject'); }
}

export class CylinderObject extends ShapeObject {
  constructor(host, options) { super(host, 'addCylinder', options, 'CylinderObject'); }
}

export class FloorObject extends ShapeObject {
  constructor(host, options) { super(host, 'addFloor', options, 'FloorObject'); }
}

export class TextObject extends CreatorObject {
  constructor(host, text, options) {
    const ref = { current: null };
    super(
      createFromHost('TextObject', host, 'addText', text, withClassInteract(options, ref)),
      'TextObject'
    );
    ref.current = this;
  }

  get mesh() { return this.object; }
  get interactable() { return this.object.interactable ?? null; }
  get text() { return this.object.text ?? ''; }

  setText(text) {
    this.object.setText(text);
    return this;
  }
}

export class LightObject extends CreatorObject {
  constructor(host, options) {
    super(createFromHost('LightObject', host, 'addLight', options), 'LightObject');
  }

  get light() { return this.object; }
  get intensity() { return this.object.intensity; }
  set intensity(value) { this.setIntensity(value); }
  get color() { return this.object.color; }

  setIntensity(value) {
    if (!Number.isFinite(value) || value < 0)
      throw new Error('LightObject: intensity は 0 以上の数で指定してください');
    this.object.intensity = value;
    return this;
  }

  setColor(color) {
    this.object.color.set(color);
    return this;
  }
}

class CreatorAttachment {
  #handle;
  #removed = false;

  constructor(handle, label) {
    if (!handle || typeof handle.remove !== 'function')
      throw new Error(`${label}: 登録できませんでした（app か context を第1引数に渡してください）`);
    this.#handle = handle;
  }

  get handle() { return this.#handle; }
  get removed() { return this.#removed; }

  remove() {
    if (this.#removed) return false;
    const result = this.#handle.remove();
    this.#removed = true;
    return result;
  }

  dispose() { return this.remove(); }
}

function unwrapTarget(target) {
  return target instanceof CreatorObject ? target.object : target;
}

export class Collider extends CreatorAttachment {
  constructor(host, target, options) {
    super(createFromHost('Collider', host, 'addCollider', unwrapTarget(target), options), 'Collider');
  }

  get collider() { return this.handle.collider; }
}

export class Interactable extends CreatorAttachment {
  constructor(host, target, interact) {
    const ref = { current: target };
    const wrapped = withClassInteract({ interact }, ref).interact;
    super(
      createFromHost('Interactable', host, 'addInteractable', unwrapTarget(target), wrapped),
      'Interactable'
    );
  }

  get id() { return this.handle.id; }
}

export class Seat extends CreatorAttachment {
  constructor(host, target, options) {
    super(createFromHost('Seat', host, 'addSeat', unwrapTarget(target), options), 'Seat');
  }

  get id() { return this.handle.id; }
  get seat() { return this.handle.seat; }
}
