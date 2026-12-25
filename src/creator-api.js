// 制作者向けの小さなAPI。Three.js を直接触らなくても、物を置ける。
//
// API群の入口は objects にまとめるのが推奨（app.objects / context.objects）。
// クラス形も関数形も同じ仕組みで、どちらを使ってもよい。移行の強制はない。
//
// クラス形は「作る」と「部屋に入れる」を分ける。コンストラクタに app は渡さない。
// 作っただけでは表示も当たり判定も座席も操作も無く、objects.add() で有効になる。
// 自分で設計した物は継承して作れる。
//
//   class MyBench extends BoxObject {
//     constructor() {
//       super({ size: [1.8, 0.45, 0.6], position: [-2, 0.225, -3], seat: true,
//               interact: { verb: '調べる', run: (bench) => {} } }); // bench は MyBench そのもの
//     }
//   }
//   const bench = new MyBench();
//   app.objects.add(bench);        // プラグインの中では context.objects.add(bench)
//   app.objects.remove(bench);     // 部屋から外す（また add できる）
//   bench.dispose();               // 外して素材も破棄する
//
//   const sign = new TextObject('ようこそ', { position: [0, 2, -3] });
//   const lamp = new LightObject({ position: [0, 3, -3] });
//   app.objects.add(sign);
//   app.objects.add(lamp);
//
// 関数形は作って追加まで一気に行う短い書き方。戻り値はメッシュ（明かりは光源）。
//
//   const box = app.objects.addBox({ position: [0, 0.5, -3], color: 0x39d5ff });
//   box.dispose();
//   app.objects.addBox({ interact: { verb: '開ける', run: (box) => {} } });
//   app.objects.addBox({ size: [1.8, 0.45, 0.6], seat: true });
//   app.objects.addSphere({ radius: 0.5, position: [2, 0.5, -3] });
//   app.objects.addCylinder({ radius: 0.4, height: 1.2, position: [-2, 0.6, -3] });
//   app.objects.addFloor({ size: [10, 10], color: 0x334155 });
//   app.objects.addText('ようこそ', { position: [0, 2, -3] }); // setText() で書き換え
//   app.objects.addLight({ position: [0, 3, -3], color: 0xffd9a0 });
//
// 自分で作った物への付属も同じ形。作って objects.add() で有効になる。
//
//   const collider = new Collider(mesh, { top: false });
//   app.objects.add(collider);
//   collider.remove();
//   // 関数形は一気に付ける: app.objects.addCollider(mesh, { top: false })
//   // 操作は Interactable / addInteractable、座席は Seat / addSeat も同じ
//
// app.addBox / context.addBox の直下の関数形もそのまま使える。
// 旧クラス形（第1引数に app / context を渡す形）も互換として残すが、新規は上の形。
//
// 音は audio プラグインの playSfx に一本化した（host.plugins.get('audio').playSfx(name, { volume, shared, at })）。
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

// ---- 宣言の検査（作る時点で理由付きエラーにする） ----
const INTERACT_KEYS = new Set(['verb', 'name', 'run', 'reach', 'approach', 'available']);
function normalizeInteract(interact) {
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
  return specs;
}

const SEAT_KEYS = new Set(['yaw', 'faceYaw', 'height', 'seatY', 'offset', 'approachYaw']);
function normalizeSeat(options = true) {
  const value = options === true ? {} : options;
  checkKeys('addSeat', value, SEAT_KEYS);
  const { yaw, faceYaw, height, seatY, offset = [0, 0], approachYaw } = value;
  if (yaw !== undefined && faceYaw !== undefined && yaw !== faceYaw)
    throw new Error('addSeat: yaw と faceYaw は同じ意味なので、どちらか一方で指定してください');
  if (height !== undefined && seatY !== undefined && height !== seatY)
    throw new Error('addSeat: height と seatY は同じ意味なので、どちらか一方で指定してください');
  const facing = faceYaw ?? yaw;
  const top = seatY ?? height;
  for (const [name, v] of [['yaw', facing], ['height', top], ['approachYaw', approachYaw]])
    if (v !== undefined && !Number.isFinite(v)) throw new Error(`addSeat: ${name} は数で指定してください`);
  if (top !== undefined && top <= 0) throw new Error('addSeat: height は正の数で指定してください');
  const off = Array.isArray(offset) ? offset : [offset?.x, offset?.z];
  if (off.length !== 2 || off.some((v) => !Number.isFinite(v)))
    throw new Error('addSeat: offset は [x, z] の数で指定してください');
  return { facing, top, offset: off, approachYaw };
}

const COLLIDER_KEYS = new Set(['top', 'margin', 'follow']);
function normalizeCollider(options = {}) {
  const value = options === true ? {} : options;
  checkKeys('addCollider', value, COLLIDER_KEYS);
  const { top = true, margin = 0, follow = false } = value;
  if (!Number.isFinite(margin) || margin < 0)
    throw new Error(`addCollider: margin は 0 以上の数で指定してください（${margin}）`);
  return { top: Boolean(top), margin, follow: Boolean(follow) };
}

// ---- 物を作る（まだ部屋には入っていない） ----
function buildShape(api, geometry, options, defaultPosition, defaultCollider = true) {
  try {
    checkKeys(api, options, SHAPE_KEYS);
    const {
      rotationY = 0, color = 0x9ca3af, opacity = 1, name, parent,
      collider = defaultCollider, castShadow = true, receiveShadow = true
    } = options;
    if (parent !== undefined && !parent?.add)
      throw new Error(`${api}: parent は THREE の Group / Scene で指定してください`);
    if (!Number.isFinite(rotationY)) throw new Error(`${api}: rotationY は数で指定してください`);
    if (!(opacity >= 0 && opacity <= 1)) throw new Error(`${api}: opacity は 0〜1 で指定してください`);
    const position = positionOf(api, options.position, defaultPosition);
    const colliderSpec = collider ? normalizeCollider(collider) : null;
    const interactSpecs = options.interact ? normalizeInteract(options.interact) : null;
    const seatSpec = options.seat ? normalizeSeat(options.seat) : null;
    const material = new THREE.MeshStandardMaterial({
      color, roughness: 0.8, metalness: 0,
      ...(opacity < 1 ? { transparent: true, opacity } : {})
    });
    const mesh = new THREE.Mesh(geometry, material);
    if (name !== undefined) mesh.name = String(name);
    mesh.position.set(...position);
    mesh.rotation.y = rotationY;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.collider = null;
    mesh.interactable = null;
    mesh.seat = null;
    return {
      object: mesh, parent, colliderSpec, interactSpecs, seatSpec,
      disposeResources: () => { geometry.dispose(); material.dispose(); }
    };
  } catch (error) {
    geometry.dispose();
    throw error;
  }
}

function buildBox(options = {}) {
  checkKeys('addBox', options, SHAPE_KEYS);
  const [width, height, depth] = sizeOf('addBox', options, [1, 1, 1]);
  return buildShape('addBox', new THREE.BoxGeometry(width, height, depth), options, [0, height / 2, -3]);
}

function buildSphere(options = {}) {
  checkKeys('addSphere', options, SHAPE_KEYS);
  const radius = positive('addSphere', 'radius', options.radius ?? 0.5);
  return buildShape('addSphere', new THREE.SphereGeometry(radius, 32, 24), options, [0, radius, -3]);
}

function buildCylinder(options = {}) {
  checkKeys('addCylinder', options, SHAPE_KEYS);
  const radius = options.radius ?? 0.5;
  const radiusTop = positive('addCylinder', 'radiusTop', options.radiusTop ?? radius);
  const radiusBottom = positive('addCylinder', 'radiusBottom', options.radiusBottom ?? radius);
  const height = positive('addCylinder', 'height', options.height ?? 1);
  return buildShape(
    'addCylinder',
    new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 32),
    options,
    [0, height / 2, -3]
  );
}

function buildFloor(options = {}) {
  checkKeys('addFloor', options, SHAPE_KEYS);
  // 床に高さはないため、[幅, 奥行き] でも指定できる
  const { size } = options;
  const flat = Array.isArray(size) && size.length === 2 ? { size: [size[0], 1, size[1]] } : options;
  const [width, , depth] = sizeOf('addFloor', flat, [10, 1, 10]);
  const built = buildShape('addFloor', new THREE.PlaneGeometry(width, depth), options, [0, 0, 0], false);
  built.object.rotation.x = -Math.PI / 2;
  built.object.castShadow = false;
  return built;
}

const TEXT_KEYS = new Set(['position', 'rotationY', 'width', 'height', 'color', 'background', 'fontSize', 'name', 'parent', 'interact', 'doubleSide']);
function buildText(text, options = {}) {
  checkKeys('addText', options, TEXT_KEYS);
  const width = positive('addText', 'width', options.width ?? 2);
  const height = positive('addText', 'height', options.height ?? 0.6);
  if (options.parent !== undefined && !options.parent?.add)
    throw new Error('addText: parent は THREE の Group / Scene で指定してください');
  const position = positionOf('addText', options.position, [0, 1.8, -3]);
  const rotationY = options.rotationY ?? 0;
  if (!Number.isFinite(rotationY)) throw new Error('addText: rotationY は数で指定してください');
  const interactSpecs = options.interact ? normalizeInteract(options.interact) : null;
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
  mesh.position.set(...position);
  mesh.rotation.y = rotationY;
  mesh.interactable = null;
  const built = {
    object: mesh, parent: options.parent, colliderSpec: null, interactSpecs, seatSpec: null,
    invalidate: () => {},
    disposeResources: () => { geometry.dispose(); material.dispose(); texture.dispose(); }
  };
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
    built.invalidate();
  };
  mesh.setText = draw;
  draw(text);
  return built;
}

const LIGHT_KEYS = new Set(['type', 'position', 'color', 'intensity', 'distance', 'name', 'parent']);
function buildLight(options = {}) {
  checkKeys('addLight', options, LIGHT_KEYS);
  const type = options.type ?? 'point';
  if (options.parent !== undefined && !options.parent?.add)
    throw new Error('addLight: parent は THREE の Group / Scene で指定してください');
  const intensity = options.intensity ?? (type === 'ambient' ? 0.6 : type === 'directional' ? 2 : 20);
  if (!Number.isFinite(intensity) || intensity < 0) throw new Error('addLight: intensity は 0 以上の数で指定してください');
  const position = positionOf('addLight', options.position, [0, 3, -3]);
  let light;
  if (type === 'point') light = new THREE.PointLight(options.color ?? 0xffffff, intensity, options.distance ?? 0);
  else if (type === 'directional') light = new THREE.DirectionalLight(options.color ?? 0xffffff, intensity);
  else if (type === 'ambient') light = new THREE.AmbientLight(options.color ?? 0xffffff, intensity);
  else throw new Error(`addLight: type は 'point'・'directional'・'ambient' のどれかです（${type}）`);
  if (options.name !== undefined) light.name = String(options.name);
  light.position.set(...position);
  const nativeDispose = light.dispose?.bind(light);
  return {
    object: light, parent: options.parent, colliderSpec: null, interactSpecs: null, seatSpec: null,
    disposeResources: () => nativeDispose?.()
  };
}

// 旧クラス形の第1引数（app / context / objects 名前空間）を見分ける。
// 新形のオプションや対象メッシュとは形が違うので、互換として受けられる。
function isHost(value) {
  return Boolean(value && typeof value === 'object' && (
    typeof value.objects?.add === 'function' ||
    typeof value.addBox === 'function' ||
    typeof value.addText === 'function'
  ));
}

function attachLegacy(target, host, label) {
  const add = typeof host.objects?.add === 'function'
    ? (obj) => host.objects.add(obj)
    : typeof host.add === 'function'
      ? (obj) => host.add(obj)
      : null;
  if (!add)
    throw new Error(`${label}: app か context を渡す旧形は使えません。new ${label}({...}) で作って app.objects.add(...) してください`);
  add(target);
}

function unwrapTarget(target) {
  return target instanceof CreatorObject ? target.object : target;
}

// ---- クラス形の土台 ----
// 作っただけでは部屋に入っていない。objects.add() で表示・当たり判定・
// 座席・操作が有効になり、remove() で外れてまた add でき、dispose() で破棄する。
export class CreatorObject {
  constructor(built, label = 'CreatorObject') {
    if (!built?.object)
      throw new Error(`${label}: 物の指定が必要です（例: new ${label}({ position: [0, 0.5, -3] })）`);
    this._built = built;
    this._object = built.object;
    this._label = label;
    this._env = null;
    this._handles = null;
    this._disposed = false;
    // 関数形の戻り値（メッシュ）から dispose() しても状態がずれないようにする
    this._object.dispose = () => this.dispose();
    if (built.legacyHost) attachLegacy(this, built.legacyHost, label);
  }

  // THREE 側の実体。細かい見た目を触る場合の逃げ道。
  get object() { return this._object; }
  get position() { return this._object.position; }
  get name() { return this._object.name; }
  set name(value) { this._object.name = String(value); }
  get visible() { return this._object.visible; }
  set visible(value) { this._object.visible = Boolean(value); }
  get added() { return this._env !== null; }
  get disposed() { return this._disposed; }

  _attach(env) {
    if (this._disposed)
      throw new Error(`${this._label}: dispose() 済みの物は追加できません。新しく作ってください`);
    if (this._env === env) return false;
    if (this._env)
      throw new Error(`${this._label}: すでに別の部屋に追加されています。先に remove() してください`);
    const built = this._built;
    if ((built.interactSpecs || built.seatSpec) && !env.registries?.register)
      throw new Error(`${this._label}: 操作・座席の登録先がありません（createMetaroom 経由で使ってください）`);
    const parent = built.parent ?? env.scene;
    if (!parent?.add)
      throw new Error(`${this._label}: parent は THREE の Group / Scene で指定してください`);
    parent.add(this._object);
    const handles = { collider: null, interact: null, seat: null };
    try {
      // 当たり判定は置いた後の姿勢で測る
      if (built.colliderSpec) handles.collider = env.registerCollider(this._object, built.colliderSpec);
      if (built.interactSpecs)
        handles.interact = env.registerInteractable(this._interactOwner ?? this, this._object, built.interactSpecs);
      if (built.seatSpec) handles.seat = env.registerSeat(this._object, built.seatSpec);
    } catch (error) {
      handles.seat?.remove();
      handles.interact?.remove();
      handles.collider?.remove();
      this._object.removeFromParent();
      throw error;
    }
    this._env = env;
    this._handles = handles;
    if ('collider' in this._object) this._object.collider = handles.collider?.collider ?? null;
    if ('interactable' in this._object) this._object.interactable = handles.interact;
    if ('seat' in this._object) this._object.seat = handles.seat;
    if (built.invalidate !== undefined) built.invalidate = env.invalidate;
    env.invalidate();
    return true;
  }

  // 部屋から外す。素材は破棄しないので、また add できる。
  remove() {
    if (!this._env) return false;
    const env = this._env;
    this._handles?.seat?.remove();
    this._handles?.interact?.remove();
    this._handles?.collider?.remove();
    this._object.removeFromParent();
    if ('collider' in this._object) this._object.collider = null;
    if ('interactable' in this._object) this._object.interactable = null;
    if ('seat' in this._object) this._object.seat = null;
    if (this._built.invalidate !== undefined) this._built.invalidate = () => {};
    this._env = null;
    this._handles = null;
    env.invalidate();
    return true;
  }

  dispose() {
    if (this._disposed) return false;
    this.remove();
    this._built.disposeResources();
    this._disposed = true;
    return true;
  }
}

const SHAPE_BUILDERS = { box: buildBox, sphere: buildSphere, cylinder: buildCylinder, floor: buildFloor };

export class ShapeObject extends CreatorObject {
  constructor(kind, args, label) {
    const builder = SHAPE_BUILDERS[kind];
    if (!builder) throw new Error(`ShapeObject: 知らない形 ${kind}`);
    const [first, second] = args;
    const built = isHost(first)
      ? { ...builder(second ?? {}), legacyHost: first }
      : builder(first ?? {});
    super(built, label);
  }

  get mesh() { return this.object; }
  get collider() { return this._handles?.collider?.collider ?? null; }
  get interactable() { return this._handles?.interact ?? null; }
  get seat() { return this._handles?.seat ?? null; }

  setColor(color) {
    if (!this.object.material?.color?.set)
      throw new Error(`${this.constructor.name}: 色を変えられる素材がありません`);
    this.object.material.color.set(color);
    return this;
  }
}

export class BoxObject extends ShapeObject {
  constructor(...args) { super('box', args, 'BoxObject'); }
}

export class SphereObject extends ShapeObject {
  constructor(...args) { super('sphere', args, 'SphereObject'); }
}

export class CylinderObject extends ShapeObject {
  constructor(...args) { super('cylinder', args, 'CylinderObject'); }
}

export class FloorObject extends ShapeObject {
  constructor(...args) { super('floor', args, 'FloorObject'); }
}

export class TextObject extends CreatorObject {
  constructor(...args) {
    const [first, second, third] = args;
    const built = isHost(first)
      ? { ...buildText(second, third ?? {}), legacyHost: first }
      : buildText(first, second ?? {});
    super(built, 'TextObject');
  }

  get mesh() { return this.object; }
  get interactable() { return this._handles?.interact ?? null; }
  get text() { return this.object.text ?? ''; }

  setText(text) {
    if (this.disposed) throw new Error('TextObject: dispose() 済みの看板は書き換えられません');
    this.object.setText(text);
    return this;
  }
}

export class LightObject extends CreatorObject {
  constructor(...args) {
    const [first, second] = args;
    const built = isHost(first)
      ? { ...buildLight(second ?? {}), legacyHost: first }
      : buildLight(first ?? {});
    super(built, 'LightObject');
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

// 自分で作った物への付属（当たり判定・操作・座席）。
// 物と同じく、作って objects.add() で有効になり、remove() で外れる。
class CreatorAttachment {
  constructor(kind, target, spec, label, legacyHost) {
    this._kind = kind;
    this._target = target;
    this._mesh = unwrapTarget(target);
    this._spec = spec;
    this._label = label;
    this._env = null;
    this._handle = null;
    this._disposed = false;
    if (legacyHost) attachLegacy(this, legacyHost, label);
  }

  get added() { return this._env !== null; }
  get removed() { return this._env === null; }
  get disposed() { return this._disposed; }
  get handle() { return this._handle; }

  _attach(env) {
    if (this._disposed)
      throw new Error(`${this._label}: dispose() 済みの付属は追加できません。新しく作ってください`);
    if (this._env === env) return false;
    if (this._env)
      throw new Error(`${this._label}: すでに別の部屋に追加されています。先に remove() してください`);
    if (this._kind !== 'collider' && !env.registries?.register)
      throw new Error(`${this._label}: 登録先がありません（createMetaroom 経由で使ってください）`);
    if (this._kind === 'collider') this._handle = env.registerCollider(this._mesh, this._spec);
    else if (this._kind === 'interactable') this._handle = env.registerInteractable(this._target, this._mesh, this._spec);
    else this._handle = env.registerSeat(this._mesh, this._spec);
    this._env = env;
    env.invalidate();
    return true;
  }

  remove() {
    if (!this._env) return false;
    const env = this._env;
    this._handle?.remove();
    this._handle = null;
    this._env = null;
    env.invalidate();
    return true;
  }

  dispose() {
    if (this._disposed) return false;
    this.remove();
    this._disposed = true;
    return true;
  }
}

function parseAttachmentArgs(args) {
  const [first, second, third] = args;
  return isHost(first)
    ? { legacyHost: first, target: second, options: third }
    : { legacyHost: null, target: first, options: second };
}

export class Collider extends CreatorAttachment {
  constructor(...args) {
    const { legacyHost, target, options } = parseAttachmentArgs(args);
    if (!target || typeof unwrapTarget(target)?.updateWorldMatrix !== 'function')
      throw new Error('Collider: 対象の物（THREE.Mesh / Group）を指定してください');
    super('collider', target, normalizeCollider(options ?? {}), 'Collider', legacyHost);
  }

  get collider() { return this._handle?.collider ?? null; }
}

export class Interactable extends CreatorAttachment {
  constructor(...args) {
    const { legacyHost, target, options } = parseAttachmentArgs(args);
    if (!target || (typeof target !== 'object' && typeof target !== 'function'))
      throw new Error('Interactable: 対象の物を指定してください');
    super('interactable', target, normalizeInteract(options), 'Interactable', legacyHost);
  }

  get id() { return this._handle?.id ?? null; }
}

export class Seat extends CreatorAttachment {
  constructor(...args) {
    const { legacyHost, target, options } = parseAttachmentArgs(args);
    const mesh = unwrapTarget(target);
    if (!mesh?.position || !mesh?.geometry)
      throw new Error('Seat: 対象の物（THREE.Mesh）を指定してください');
    super('seat', target, normalizeSeat(options ?? true), 'Seat', legacyHost);
  }

  get id() { return this._handle?.id ?? null; }
  get seat() { return this._handle?.seat ?? null; }
}

// ---- 部屋への登録（app / context 側） ----
export function createCreatorApi({ scene, hooks, registries, invalidate = () => {} } = {}) {
  if (!scene?.add) throw new Error('createCreatorApi: scene が必要です');
  if (!hooks?.filter || !hooks?.on || !hooks?.emit) throw new Error('createCreatorApi: hooks が必要です');

  let interactableCount = 0;
  let seatCount = 0;

  const env = {
    scene, registries, invalidate,
    registerCollider(mesh, spec) {
      const collider = colliderFromObject(mesh, spec);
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
    },
    registerInteractable(owner, mesh, specs) {
      const id = `creator-interactable-${++interactableCount}`;
      const off = registries.register('interactable', id, {
        action: () => specs.map((spec) => ({
          target: mesh.position ?? mesh,
          verb: spec.verb,
          name: spec.name,
          reach: spec.reach,
          approach: spec.approach,
          available: spec.available,
          ...(specs.length > 1 ? { group: id, key: spec.key } : {}),
          run: () => spec.run(owner)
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
    },
    registerSeat(mesh, spec) {
      // 座面は物の上面・中心から決める。手で座標を計算しなくてよい
      mesh.updateWorldMatrix?.(true, false);
      const bounds = new THREE.Box3().setFromObject(mesh);
      const center = bounds.getCenter(new THREE.Vector3());
      const round = (v) => Math.round(v * 1e6) / 1e6;
      const seat = {
        x: round(center.x + spec.offset[0]),
        wz: round(center.z + spec.offset[1]),
        seatY: spec.top ?? round(bounds.max.y),
        faceYaw: spec.facing ?? mesh.rotation?.y ?? 0,
        ...(spec.approachYaw !== undefined ? { approachYaw: spec.approachYaw } : {})
      };
      const id = `creator-seat-${++seatCount}`;
      const off = registries.register('seat', id, { seat });
      let removed = false;
      return {
        id, seat,
        remove() {
          if (removed) return false;
          removed = true;
          off();
          invalidate();
          return true;
        }
      };
    }
  };

  // 作った物を部屋に入れる。表示・当たり判定・座席・操作が有効になる。
  function add(target) {
    if (!(target instanceof CreatorObject) && !(target instanceof CreatorAttachment))
      throw new Error('objects.add: BoxObject 等のクラスで作った物を渡してください（例: app.objects.add(new BoxObject({ position: [0, 0.5, -3] }))）');
    target._attach(env);
    return target;
  }

  // 部屋から外す。素材は破棄しないので、また add できる。
  function remove(target) {
    if (!(target instanceof CreatorObject) && !(target instanceof CreatorAttachment))
      throw new Error('objects.remove: BoxObject 等のクラスで作った物を渡してください');
    if (target._env && target._env !== env)
      throw new Error('objects.remove: 別の部屋に追加されている物です。追加した側で remove() してください');
    return target.remove();
  }

  // 関数形は作って追加まで一気に行い、メッシュ（明かりは光源）を返す。
  // interact の run には戻り値のメッシュそのものが渡る。
  const place = (object) => {
    object._interactOwner = object.object;
    try {
      add(object);
    } catch (error) {
      object.dispose();
      throw error;
    }
    return object.object;
  };

  const addBox = (options = {}) => place(new BoxObject(options));
  const addSphere = (options = {}) => place(new SphereObject(options));
  const addCylinder = (options = {}) => place(new CylinderObject(options));
  const addFloor = (options = {}) => place(new FloorObject(options));
  const addText = (text, options = {}) => place(new TextObject(text, options));
  const addLight = (options = {}) => place(new LightObject(options));

  const attach = (attachment) => {
    try {
      add(attachment);
    } catch (error) {
      attachment.dispose();
      throw error;
    }
    return attachment;
  };
  const addCollider = (target, options) => attach(new Collider(target, options));
  const addInteractable = (target, interact) => attach(new Interactable(target, interact));
  const addSeat = (target, options) => attach(new Seat(target, options));

  // API群をまとめた名前空間。app.objects / context.objects として出る。
  // addBox 等は直下の関数形（app.addBox 等）と同じ関数。
  const objects = Object.freeze({
    add, remove,
    addBox, addSphere, addCylinder, addFloor, addCollider, addInteractable, addSeat, addText, addLight
  });
  return {
    addBox, addSphere, addCylinder, addFloor, addCollider, addInteractable, addSeat, addText, addLight,
    objects
  };
}
