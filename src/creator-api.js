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
//   app.objects.addBox({ size: [4, 3, 0.2], surface: 'tile' }); // 質感（surfaces.js）
//   app.objects.addBox({ interact: { verb: '開ける', run: (box) => {} } });
//   app.objects.addBox({ size: [1.8, 0.45, 0.6], seat: true });
//   app.objects.addSphere({ radius: 0.5, position: [2, 0.5, -3] });
//   app.objects.addCylinder({ radius: 0.4, height: 1.2, position: [-2, 0.6, -3] });
//   app.objects.addFloor({ size: [10, 10], color: 0x334155 });
//   app.objects.addRoom({ size: [6, 8], openings: { north: [{ width: 1.2 }] } }); // 床・壁・天井。出入口付き
//   app.objects.addWall({ from: [-3, -4], to: [3, -4], openings: [{ at: 1, width: 1, height: 1, bottom: 0.9 }] }); // 窓付きの壁
//   app.objects.addText('ようこそ', { position: [0, 2, -3] }); // setText() で書き換え
//   app.objects.addText('案内', { position: [0, 2, -5], wall: true }); // 近くの壁の表面に付ける
//   app.objects.addText('始発は 5:12。', { title: '係員のメモ', paper: true, flat: true, position: [0, 0.75, -2], interact: { verb: '読む', examine: true } }); // 手に取って読む紙
//   app.objects.addLight({ position: [0, 3, -3], color: 0xffd9a0 });
//   app.objects.addModel('./chair.glb', { height: 0.9, position: [1, 0, -2] }); // position は底面の中央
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
//
// 音は audio プラグインの playSfx に一本化した（host.plugins.get('audio').playSfx(name, { volume, shared, at })）。
// 細かい見た目が要る場合は今までどおり THREE を直接使ってよい。ここは入口を短くするためのもの。
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { frontOf } from './interaction/interaction-reach.js';
import { colliderFromObject } from './world/collider.js';
import { surfaceColor, surfaceMaterial, surfaceUV } from './surfaces.js';
import { createExamine } from './world/examine.js';
import { fitModel, loadModel } from './world/model.js';
import { findFloating } from './world/floating-check.js';
import { findOverlaps } from './world/overlap-check.js';
import { drawPaper } from './world/paper.js';
import { openingsOf, roomLayout, SIDES, solidSpans, wallGeometry } from './world/walls.js';
import { attachToFloor, attachToWall, measureSeat } from './world/shape-probe.js';
import { StaticObject, WorldObject } from './world/world-object.js';

export { StaticObject };

const SHAPE_KEYS = new Set([
  'size', 'width', 'height', 'depth', 'radius', 'radiusTop', 'radiusBottom',
  'position', 'rotationY', 'color', 'opacity', 'name', 'parent', 'collider',
  'castShadow', 'receiveShadow', 'interact', 'seat', 'surface'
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
const INTERACT_KEYS = new Set(['verb', 'name', 'run', 'reach', 'approach', 'available', 'front', 'examine']);
function normalizeInteract(interact) {
  const specs = (Array.isArray(interact) ? interact : [interact]).map((spec, i) => {
    const value = typeof spec === 'function' ? { run: spec } : spec;
    checkKeys('addInteractable', value, INTERACT_KEYS);
    const { verb = '調べる', name, run, reach, approach, available, front, examine = false } = value;
    if (typeof run !== 'function' && !(examine && run === undefined))
      throw new Error('addInteractable: run（操作したときに呼ぶ関数）か examine: true（手に取って見る）が必要です');
    if (reach !== undefined) positive('addInteractable', 'reach', reach);
    if (available !== undefined && typeof available !== 'function')
      throw new Error('addInteractable: available は関数で指定してください');
    return { verb: String(verb), name: name === undefined ? undefined : String(name), run, reach, approach, available, front, examine: Boolean(examine), key: i };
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

const COLLIDER_KEYS = new Set(['top', 'margin', 'follow', 'mode']);
function normalizeCollider(options = {}) {
  const value = options === true ? {} : options;
  checkKeys('addCollider', value, COLLIDER_KEYS);
  // StaticObject の当たり判定は硬い（hard）が原則。柔らかく・無しにしたい物は
  // EntityObject（static collider）か AvatarEntity（collider）で設計する
  if (value.mode !== undefined && value.mode !== 'hard')
    throw new Error(`addCollider: StaticObject の当たり判定は硬い（hard）が原則です（mode: ${value.mode}）。柔らかい・なしは EntityObject / AvatarEntity で設計してください`);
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
      rotationY = 0, color, opacity = 1, name, parent, surface,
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
    const look = opacity < 1 ? { transparent: true, opacity } : {};
    const material = surface === undefined
      ? new THREE.MeshStandardMaterial({ color: color ?? 0x9ca3af, roughness: 0.8, metalness: 0, ...look })
      : surfaceMaterial(surface, { ...(color !== undefined && { color }), ...look });
    if (surface !== undefined) surfaceUV(geometry, material);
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

const TEXT_KEYS = new Set(['position', 'rotationY', 'width', 'height', 'color', 'background', 'fontSize', 'name', 'parent', 'interact', 'doubleSide', 'wall', 'flat', 'paper', 'title']);
function buildText(text, options = {}) {
  checkKeys('addText', options, TEXT_KEYS);
  // 紙の既定の大きさは A4
  const width = positive('addText', 'width', options.width ?? (options.paper ? 0.21 : 2));
  const height = positive('addText', 'height', options.height ?? (options.paper ? 0.297 : 0.6));
  if (options.title !== undefined && !options.paper) throw new Error('addText: title は paper と一緒に指定してください');
  if (options.flat && options.wall) throw new Error('addText: flat（水平に置く）と wall（壁に付ける）は、どちらか一方で指定してください');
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
  // 紙は部屋の光を受ける。看板は暗い所でも読めるよう、光を受けない
  const side = options.doubleSide === false ? THREE.FrontSide : THREE.DoubleSide;
  const material = options.paper
    ? new THREE.MeshStandardMaterial({ map: texture, roughness: 0.95, side })
    : new THREE.MeshBasicMaterial({ map: texture, transparent: true, side });
  const geometry = new THREE.PlaneGeometry(width, height);
  if (options.flat) geometry.rotateX(-Math.PI / 2).translate(0, 0.004, 0); // 置いた面から少し離す
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = Boolean(options.paper);
  if (options.name !== undefined) mesh.name = String(options.name);
  mesh.position.set(...position);
  mesh.rotation.y = rotationY;
  mesh.interactable = null;
  const built = {
    object: mesh, parent: options.parent, colliderSpec: null, interactSpecs, seatSpec: null,
    // rotationY を書いた場合は向きを変えず、奥行きだけを合わせる
    wall: options.wall ? { keepYaw: options.rotationY !== undefined } : null,
    invalidate: () => {},
    disposeResources: () => { geometry.dispose(); material.dispose(); texture.dispose(); }
  };
  const draw = (value) => {
    if (options.paper) {
      drawPaper(canvas, { title: options.title, text: String(value ?? ''), paper: options.paper === true ? '#efe6d0' : options.paper, ink: options.color ?? '#2a241c' });
      texture.needsUpdate = true;
      mesh.text = String(value ?? '');
      return built.invalidate();
    }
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

function unwrapTarget(target) {
  return target instanceof StaticObject ? target.object : target;
}

// ---- クラス形の土台は StaticObject（world/world-object.js） ----
// 階層は確定: WorldObject > StaticObject（BoxObject 等）/ EntityObject > AvatarEntity。
// 分類軸は原則固定かどうか。StaticObject は原則固定配置で、例外的に
// 表示内容などを共有しても分類は変わらない。座標が動く・共有される
// ようになった時点で EntityObject へ昇格しうる。

const SHAPE_BUILDERS = { box: buildBox, sphere: buildSphere, cylinder: buildCylinder, floor: buildFloor };

export class ShapeObject extends StaticObject {
  constructor(kind, options, label) {
    const builder = SHAPE_BUILDERS[kind];
    if (!builder) throw new Error(`ShapeObject: 知らない形 ${kind}`);
    super(builder(options), label);
  }

  get mesh() { return this.object; }
  get collider() { return this._handles?.collider?.collider ?? null; }
  get interactable() { return this._handles?.interact ?? null; }
  get seat() { return this._handles?.seat ?? null; }

  setColor(color) {
    if (!this.object.material?.color?.set)
      throw new Error(`${this.constructor.name}: 色を変えられる素材がありません`);
    surfaceColor(this.object.material, color);
    return this;
  }
}

export class BoxObject extends ShapeObject {
  constructor(options = {}) { super('box', options, 'BoxObject'); }
}

export class SphereObject extends ShapeObject {
  constructor(options = {}) { super('sphere', options, 'SphereObject'); }
}

export class CylinderObject extends ShapeObject {
  constructor(options = {}) { super('cylinder', options, 'CylinderObject'); }
}

export class FloorObject extends ShapeObject {
  constructor(options = {}) { super('floor', options, 'FloorObject'); }
}

export class TextObject extends StaticObject {
  constructor(text, options = {}) {
    super(buildText(text, options), 'TextObject');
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

export class LightObject extends StaticObject {
  constructor(options = {}) {
    super(buildLight(options), 'LightObject');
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
  constructor(kind, target, spec, label) {
    this._kind = kind;
    this._target = target;
    this._mesh = unwrapTarget(target);
    this._spec = spec;
    this._label = label;
    this._env = null;
    this._handle = null;
    this._disposed = false;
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

export class Collider extends CreatorAttachment {
  constructor(target, options) {
    if (!target || typeof unwrapTarget(target)?.updateWorldMatrix !== 'function')
      throw new Error('Collider: 対象の物（THREE.Mesh / Group）を指定してください');
    super('collider', target, normalizeCollider(options ?? {}), 'Collider');
  }

  get collider() { return this._handle?.collider ?? null; }
}

export class Interactable extends CreatorAttachment {
  constructor(target, options) {
    if (!target || (typeof target !== 'object' && typeof target !== 'function'))
      throw new Error('Interactable: 対象の物を指定してください');
    super('interactable', target, normalizeInteract(options), 'Interactable');
  }

  get id() { return this._handle?.id ?? null; }
}

export class Seat extends CreatorAttachment {
  constructor(target, options) {
    const mesh = unwrapTarget(target);
    if (!mesh?.position || !mesh?.geometry)
      throw new Error('Seat: 対象の物（THREE.Mesh）を指定してください');
    super('seat', target, normalizeSeat(options ?? true), 'Seat');
  }

  get id() { return this._handle?.id ?? null; }
  get seat() { return this._handle?.seat ?? null; }
}

// ---- 部屋への登録（app / context 側） ----
export function createCreatorApi({ scene, hooks, registries, assets, invalidate = () => {}, avatar = () => null, camera = null } = {}) {
  if (!scene?.add) throw new Error('createCreatorApi: scene が必要です');
  if (!hooks?.filter || !hooks?.on || !hooks?.emit) throw new Error('createCreatorApi: hooks が必要です');

  let interactableCount = 0;
  let seatCount = 0;

  const env = {
    scene, registries, invalidate, hooks,
    // 部屋ごとの身体判定の既定（部屋定義の avatarCollision）
    roomCollision: (roomId) => {
      try { return registries?.of?.('room')?.get?.(roomId)?.avatarCollision; }
      catch { return undefined; }
    },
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
      if (specs.some((spec) => spec.examine) && !camera) throw new Error('addInteractable: examine は createMetaroom 経由で使ってください');
      const examined = createExamine(mesh, { scene, camera, hooks, avatar, invalidate });
      const off = registries.register('interactable', id, {
        action: () => specs.map((spec) => ({
          target: mesh.position ?? mesh,
          verb: spec.examine && examined.active ? '戻す' : spec.verb,
          name: spec.name,
          reach: spec.reach,
          approach: spec.approach,
          available: spec.examine && examined.active ? undefined : spec.available,
          front: spec.front === true ? () => frontOf({ target: mesh, front: true }) : spec.front,
          ...(specs.length > 1 ? { group: id, key: spec.key } : {}),
          run: () => {
            if (spec.examine) examined.toggle();
            if (!spec.examine || examined.active) spec.run?.(owner);
          }
        }))
      });
      let removed = false;
      return {
        id,
        remove() {
          if (removed) return false;
          removed = true;
          examined.putBack();
          off();
          invalidate();
          return true;
        }
      };
    },
    placeOnWall(object, options) {
      if (attachToWall(object, options).length)
        console.warn(`addText: ${object.name || '看板'} の近くに壁が見つからないため、指定した位置に置きました`);
    },
    registerSeat(mesh, spec) {
      // 座面の高さと向きは形から決める。手で座標を計算しなくてよい
      mesh.updateWorldMatrix?.(true, false);
      const bounds = new THREE.Box3().setFromObject(mesh);
      const center = bounds.getCenter(new THREE.Vector3());
      const round = (v) => Math.round(v * 1e6) / 1e6;
      const x = round(center.x + spec.offset[0]);
      const wz = round(center.z + spec.offset[1]);
      const measured = spec.top === undefined || spec.facing === undefined ? measureSeat(mesh, { x, z: wz }) : undefined;
      const seat = {
        x,
        wz,
        seatY: spec.top ?? round(measured?.seatY ?? bounds.max.y),
        faceYaw: spec.facing ?? measured?.faceYaw ?? mesh.rotation?.y ?? 0,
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
    if (!(target instanceof WorldObject && typeof target._attach === 'function') && !(target instanceof CreatorAttachment))
      throw new Error('objects.add: BoxObject / AvatarEntity 等のクラスで作った物を渡してください（例: app.objects.add(new BoxObject({ position: [0, 0.5, -3] }))）。共有する物（EntityObject）は entities に置いてください');
    target._attach(env);
    return target;
  }

  // 部屋から外す。素材は破棄しないので、また add できる。
  function remove(target) {
    if (!(target instanceof WorldObject && typeof target._attach === 'function') && !(target instanceof CreatorAttachment))
      throw new Error('objects.remove: BoxObject / AvatarEntity 等のクラスで作った物を渡してください');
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

  // モデル（.glb・.gltf）を置く。すぐに空の Group を返し、読み込みが終わると中身が入る。
  // position は底面の中央。ready は読み込みの完了を待つ Promise（失敗すると null）
  const MODEL_KEYS = new Set(['position', 'rotationY', 'width', 'height', 'depth', 'collider', 'castShadow', 'receiveShadow', 'name', 'parent']);
  // source は、素材の名前（assets）かURL
  function addModel(source, options = {}) {
    const url = assets?.url(source) ?? source;
    checkKeys('addModel', options, MODEL_KEYS);
    const { rotationY = 0, collider = true, castShadow = true, receiveShadow = true, name, parent = scene } = options;
    const sizes = ['width', 'height', 'depth'].filter((key) => options[key] !== undefined);
    if (sizes.length > 1) throw new Error(`addModel: 大きさは ${sizes.join('・')} のうち1つだけを指定してください（比率は保たれます）`);
    for (const key of sizes) positive('addModel', key, options[key]);
    if (!Number.isFinite(rotationY)) throw new Error('addModel: rotationY は数で指定してください');
    if (!parent?.add) throw new Error('addModel: parent は THREE の Group / Scene で指定してください');
    const colliderSpec = collider ? normalizeCollider(collider) : null;
    const group = new THREE.Group();
    if (name !== undefined) group.name = String(name);
    group.position.set(...positionOf('addModel', options.position, [0, 0, -3]));
    group.rotation.y = rotationY;
    parent.add(group);
    let attached = null;
    let removed = false;
    group.dispose = () => {
      removed = true;
      attached?.remove();
      group.removeFromParent();
      invalidate();
    };
    group.ready = loadModel(url).then((gltf) => {
      if (removed) return null;
      const model = cloneSkinned(gltf.scene);
      model.traverse((node) => { if (node.isMesh) Object.assign(node, { castShadow, receiveShadow }); });
      group.add(fitModel(model, options));
      group.animations = gltf.animations;
      if (colliderSpec) attached = env.registerCollider(group, colliderSpec);
      invalidate();
      return group;
    }).catch((error) => {
      const shown = String(url).slice(0, 80);
      const local = globalThis.location?.protocol === 'file:' && !/^(https?|data|blob):/.test(url);
      const known = assets?.names().filter((each) => !each.startsWith('audio/')) ?? [];
      const unnamed = !/[.:]/.test(shown);
      console.warn(`[metaroom] モデル ${shown} を読み込めません: ${unnamed ? `その名前の素材はありません（ある素材：${known.join('・') || 'なし。createMetaroom の assets に渡してください'}）` : local ? '直接開いたページからは、手元のファイルを読み込めません。embed-assets.mjs で変換してください（docs/script-tag.md の「モデルと画像を置く」）' : error?.message ?? error}`);
      return null;
    });
    return group;
  }

  // 壁。from から to（[x, z]）まで立てる。openings は出入口と窓で、at は壁の中央からの距離（from から to の向きが正）
  const WALL_KEYS = new Set(['from', 'to', 'y', 'height', 'thickness', 'openings', 'surface', 'color', 'name', 'parent']);
  function addWall(options = {}) {
    checkKeys('addWall', options, WALL_KEYS);
    const { from, to, y = 0, height = 2.6, thickness = 0.2, surface = 'wall', color, name, parent = scene } = options;
    if (![from, to].every((point) => point?.length === 2 && point.every(Number.isFinite)) || !Number.isFinite(y))
      throw new Error('addWall: from と to は [x, z]、y は床の高さの数で指定してください');
    positive('addWall', 'height', height);
    positive('addWall', 'thickness', thickness);
    const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
    const length = positive('addWall', 'from と to の距離', Math.hypot(dx, dz));
    const spans = openingsOf(options.openings, length, height);
    const material = surfaceMaterial(surface, color === undefined ? {} : { color });
    const geometry = surfaceUV(wallGeometry(length, height, thickness, spans), material);
    const wall = new THREE.Mesh(geometry, material);
    wall.castShadow = wall.receiveShadow = true;
    wall.userData.panel = { width: length, height, depth: thickness };
    if (name !== undefined) wall.name = String(name);
    wall.position.set((from[0] + to[0]) / 2, y, (from[1] + to[1]) / 2);
    wall.rotation.y = -Math.atan2(dz, dx);
    parent.add(wall);
    const colliders = solidSpans(length, spans).map(([at, width]) => {
      const solid = new THREE.Mesh(new THREE.BoxGeometry(width, height, thickness));
      solid.position.set(at, height / 2, 0);
      wall.add(solid);
      const collider = env.registerCollider(solid, { top: false });
      wall.remove(solid);
      solid.geometry.dispose();
      solid.material.dispose();
      return collider;
    });
    wall.dispose = () => {
      for (const collider of colliders) collider.remove();
      wall.removeFromParent();
      geometry.dispose();
      material.dispose();
      invalidate();
    };
    invalidate();
    return wall;
  }

  // 床・壁・天井のそろった部屋。size は内側の [幅, 奥行き]、position は床の中央。
  // 向きは north が -Z（最初の正面）、south が +Z、east が +X、west が -X
  const ROOM_KEYS = new Set(['position', 'size', 'height', 'thickness', 'openings', 'open', 'wall', 'floor', 'ceiling', 'parent']);
  function addRoom(options = {}) {
    checkKeys('addRoom', options, ROOM_KEYS);
    const { height = 2.6, thickness = 0.2, openings = {}, open = [], wall = 'wall', floor = 'wood', ceiling = 'ceiling', parent = scene } = options;
    const size = options.size ?? [6, 6];
    if (size.length !== 2) throw new Error('addRoom: size は内側の [幅, 奥行き] で指定してください');
    for (const value of size) positive('addRoom', 'size', value);
    positive('addRoom', 'height', height);
    positive('addRoom', 'thickness', thickness);
    const wrong = [...Object.keys(openings), ...open].filter((side) => !SIDES[side]);
    if (wrong.length) throw new Error(`addRoom: 知らない向き ${wrong.join('・')}（使えるのは ${Object.keys(SIDES).join('・')}）`);
    const [x, y, z] = positionOf('addRoom', options.position, [0, 0, 0]);
    // 質感の名前か、{ surface, color }
    const look = (value) => (typeof value === 'string' ? { surface: value } : value);
    const { slab, walls } = roomLayout({ size, thickness, open });
    const parts = { walls: {} };
    const plate = (top, spec) => addBox({ size: [slab.width, 0.2, slab.depth], position: [x + slab.x, top - 0.1, z + slab.z], parent, ...spec });
    if (floor) parts.floor = plate(y, look(floor));
    if (ceiling) parts.ceiling = plate(y + height + 0.2, { collider: false, ...look(ceiling) });
    for (const [side, at] of Object.entries(walls)) {
      const [cx, cz] = [x + at.x, z + at.z];
      const half = at.length / 2;
      const across = at.yaw === 0;
      parts.walls[side] = addWall({
        from: across ? [cx - half, cz] : [cx, cz - half], to: across ? [cx + half, cz] : [cx, cz + half],
        y, height, thickness, parent, openings: openings[side]?.map((opening) => ({ ...opening, at: (opening.at ?? 0) + at.shift })), ...look(wall)
      });
    }
    parts.dispose = () => { for (const part of [parts.floor, parts.ceiling, ...Object.values(parts.walls)]) part?.dispose(); };
    return parts;
  }

  // 置き間違い（ちらつく面の重なり・遮られた看板・宙に浮いた物）を調べ、Console に示して一覧を返す
  const PROBLEMS = { face: '同じ面で重なり、ちらつきます', sign: '物に遮られています', float: '何にも触れず宙に浮いています' };
  function inspect() {
    const options = { skip: avatar() };
    const issues = [...findOverlaps(scene, options), ...findFloating(scene, options)];
    for (const { kind, at, what } of issues) console.warn(`[metaroom] 配置: ${what.join(' と ')} が [${at.join(', ')}] で${PROBLEMS[kind]}`);
    return issues;
  }
  // 自分で作ったメッシュや Group を、近くの壁の表面・真下の面に合わせる
  const attached = (attach, surface) => (target, options) => {
    const list = (Array.isArray(target) ? target : [target]).map(unwrapTarget);
    const missed = attach(list, options);
    for (const object of missed) console.warn(`[metaroom] ${object.name || object.type} の近くに${surface}が見つからないため、位置を変えていません`);
    invalidate();
    return missed.length === 0;
  };

  // API群をまとめた名前空間。app.objects / context.objects として出る。
  // addBox 等は直下の関数形（app.addBox 等）と同じ関数。
  const objects = Object.freeze({
    add, remove,
    addBox, addSphere, addCylinder, addFloor, addCollider, addInteractable, addSeat, addText, addLight, addModel, addWall, addRoom,
    attachToWall: attached(attachToWall, '壁'), attachToFloor: attached(attachToFloor, '床'), inspect
  });
  return {
    addBox, addSphere, addCylinder, addFloor, addCollider, addInteractable, addSeat, addText, addLight,
    objects
  };
}
