// 物の状態を持ち、ルールを1刻みずつ進める。
// 全データを save / load できるため、確定した状態へ戻して計算し直せる（entity-session.js）。
import { immutableData, sameData, validId } from '../world-data.js';
import { pointOf } from '../point.js';
import { actionsOf, checkNames, Component, EntityObject, initialSecretOf, initialStateOf, isReservedAction, isTurn, Refusal } from './entity-object.js';

export const TICK = 1 / 30;
const DEFAULT_REACH = 1.6;
// 案内を出した位置と操作が届いた位置のずれを許す距離
const REACH_MARGIN = 1;
const MAX_SPAWNED = 4096;
const MAX_COORDINATE = 1e5; // 増やす要求で受け付ける位置（m）
const MAX_DEPTH = 32; // 物に物を付けられる段数
// 物そのものの状態を入れる名前。部品は、付けた名前で並ぶ
const SELF = 'self';
const PART_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const copy = (value) => JSON.parse(JSON.stringify(value));

// ルールの外から見せる状態。書き換えると、その場で理由付きのエラーにする
const views = new WeakMap();
const reject = () => {
  throw new Error('物の状態はルールの外から変更できません。操作（actions）として実行してください');
};
function readonly(value) {
  if (value === null || typeof value !== 'object') return value;
  if (!views.has(value))
    views.set(value, new Proxy(value, {
      get: (target, key) => (typeof key === 'symbol' || Object.hasOwn(target, key) ? readonly(target[key]) : target[key]),
      set: reject, deleteProperty: reject, defineProperty: reject, setPrototypeOf: reject
    }));
  return views.get(value);
}

// Host でない画面の規則が secret に触れたことを表す。変更を取り消し、Host の結果を待つ
const AWAIT_HOST = new Error('この処理は Host だけが実行できます');

// EntityWorld の規則は楽観実行・巻き戻し・再実行の対象なので、非同期処理を許さない。
// Promise を成功扱いすると、journal と Math.random の保護が解除された後に処理が続いてしまう。
function assertSynchronous(value, label, onError) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return value;
  if (typeof value.then !== 'function') return value;
  if (typeof value.catch === 'function')
    value.catch((error) => { try { onError(error); } catch { /* Error reporting must not create an unhandled rejection. */ } });
  throw new TypeError(`${label} は同期処理である必要があります。非同期処理の結果は、完了後に別の操作として反映してください`);
}
const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;

// following の offset を含めた位置
export function followPosition(point, yaw, { right = 0, up = 0, forward = 0 }) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  return { x: point.x + sin * forward - cos * right, y: point.y + up, z: point.z + cos * forward + sin * right };
}

// 親の位置と向きを基準にした位置と、世界座標の相互変換
export const toWorld = (parent, { position: { x, y, z }, yaw }) =>
  ({ position: followPosition(parent.position, parent.yaw, { right: -x, up: y, forward: z }), yaw: parent.yaw + yaw });
export function toLocal(parent, { position, yaw }) {
  const dx = position.x - parent.position.x, dz = position.z - parent.position.z;
  const sin = Math.sin(parent.yaw), cos = Math.cos(parent.yaw);
  return { position: { x: cos * dx - sin * dz, y: position.y - parent.position.y, z: sin * dx + cos * dz }, yaw: yaw - parent.yaw };
}

// 動く物に乗る参加者の姿勢を、その物の今の位置と向きに合わせ直す。
// pose.ride は、乗っている物から見た位置と向き。送った後に物が動いた分のずれをなくす
export function rideAlong(pose, vehicle) {
  const now = toWorld(vehicle, pose.ride), was = { position: pose.position, yaw: pose.yaw };
  const move = (position) => toWorld(now, toLocal(was, { position, yaw: 0 })).position;
  return { ...pose, ...now, points: Object.fromEntries(Object.entries(pose.points).map(([name, point]) => [name, move(point)])) };
}

export class Player {
  constructor(id, pose = null) {
    this.id = id;
    this.pose = pose ?? { position: null, yaw: 0, points: {} };
  }
  // 位置が届いていない参加者は null
  get position() { return this.pose.position; }
  get forward() { return { x: Math.sin(this.pose.yaw), y: 0, z: Math.cos(this.pose.yaw) }; }
  // follow() に渡す体の点
  point(name) { return { player: this.id, point: name }; }
  // 体の点の今の位置。操作している本人の画面と Host 以外では null になる
  at(name) { return this.pose?.points[name] ?? null; }
}

const finite = (v) => v !== null && typeof v === 'object' && ['x', 'y', 'z'].every((axis) => Number.isFinite(v[axis]));
const validRoom = (room) => room === null || room === undefined || validId(room);
function fits(data, own) {
  return finite(data?.position) && finite(data.velocity) && Number.isFinite(data.yaw) &&
    data.type === own.type && (data.parent === undefined || typeof data.parent === 'string') &&
    validRoom(data.room) &&
    (data.following === null || (typeof data.following?.player === 'string' && typeof data.following.point === 'string' &&
      ['right', 'up', 'forward'].every((key) => Number.isFinite(data.following[key])) &&
      (data.following.turn === undefined || isTurn(data.following.turn)))) &&
    namedFits(data.states, own.initial);
}
// 状態は「物・部品の名前 → 値」。項目や部品の過不足は、定義が変わったものとして受け入れる
function namedFits(values, initial) {
  return isPlain(values) &&
    Object.keys(initial).every((name) => !Object.hasOwn(values, name) || isPlain(values[name]));
}
// 足りない項目は最初の値で補い、なくなった部品の分は捨てる
const filled = (values, initial) => Object.fromEntries(Object.entries(initial).map(([name, first]) =>
  [name, copy({ ...first, ...(Object.hasOwn(values, name) && values[name]) })]));
const hasSecret = ({ initialSecret }) => Object.values(initialSecret).some((secret) => Object.keys(secret).length);
const partsOf = (object) => [[SELF, object], ...Object.entries(object.components)];
const named = (parts, read) => Object.fromEntries(parts.map(([name, part]) => [name, read(part)]));

// 親子関係は循環・深さ超過だけでなく、Room境界をまたいでもいけない。
export const parentsEnd = (objects, id) => {
  let depth = 0;
  const room = objects[id]?.room ?? null;
  for (let at = objects[id]?.parent; at !== undefined; at = Object.hasOwn(objects, at) ? objects[at]?.parent : undefined) {
    if (++depth > MAX_DEPTH) return false;
    if (Object.hasOwn(objects, at) && (objects[at]?.room ?? null) !== room) return false;
  }
  return true;
};
// 増やした数。続きの番号を付けるため、足しても変わらない大きさを断る
export const validCounts = (counts) => isPlain(counts) &&
  Object.values(counts).every((n) => Number.isSafeInteger(n) && n >= 0 && n < 2 ** 52);
export const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// 部品の書き間違いは、操作が出ないだけで気付けないため、置くときに知らせる
function checkComponents(id, object) {
  const { components, constructor } = object;
  const list = isPlain(components) ? Object.values(components) : [];
  if (!isPlain(components) || !list.every((part) => part instanceof Component) || (!list.length && constructor.components))
    throw new Error(`${id}: components には、作った部品を名前付きで並べてください（static を付けず、components = { 名前: new 部品() } と書く）`);
  for (const name of Object.keys(components))
    if (name === SELF || !PART_NAME.test(name))
      throw new Error(`${id}: 部品の名前 ${name} は使えません（英字で始まる英数字。${SELF} は物自身の名前）`);
  if (new Set(list).size !== list.length)
    throw new Error(`${id}: 同じ Component インスタンスを複数回登録できません`);
  // 置いた後に足した部品は、状態も操作も持てない
  Object.freeze(components);
}

// 規則の中で this.world から使えるもの。保存・通信・進行は EntityWorld だけが持つ
class RuleWorld {
  #world;
  constructor(world) { this.#world = world; }
  get time() { return this.#world.time; }
  get players() { return this.#world.players; }
  get objects() { return this.#world.objects; }
  player(id) { return this.#world.player(id); }
  object(id) { return this.#world.object(id); }
  components(type) { return this.#world.components(type); }
  random() { return this.#world.random(); }
  secretRandom() { return this.#world.secretRandom(); }
  spawn(type, options) { return this.#world.spawn(type, options); }
  remove(object) { return this.#world.remove(object); }
  clone(object, options) { return this.#world.clone(object, options); }
}

export class EntityWorld {
  #records = new Map(); // id → { object, parts: [[名前, 物か部品]], actions, collider, initial, initialSecret, secrets, type, failed }。type は spawn で増やした物だけにある
  #authority = true; // Host か。false の間は secret を持たない
  #secretsBefore = new Map(); // ルールの実行中に secret へ触れた記録 → 実行前の値
  #needsHost = false;
  #revealing = false;
  #revealed = new Map(); // id → 自分に見せられた内容（部品ごと）
  #waitingSecrets = new Map();
  #secretRandom;
  #types = new Map(); // 種類 → { create, canSpawn, canRemove }
  #counts = new Map(); // 増やした参加者の id（ルールなら ''）→ 増やした数。全員で同じ id になるよう共有する
  #parked = new Map(); // 取り除いた物。計算し直しで戻ったとき、同じ個体を使う
  #waiting = new Map(); // 種類が define されるのを待つデータ
  #order = null; // ルールを動かす順番。全員で揃える
  #undo = []; // ルールの実行中に増減した物を戻す処理
  #actor = '';
  #data = new Map(); // id → 共有・保存するデータ
  #slots = new Map(); // 物または部品 → { id, name }
  #players = new Map();
  #tick = 0;
  #random;
  #loaded = new Map(); // id → 最後に load で当てたデータ。以後に変えていなければ、当て直しを省く
  #journal = null; // ルールの実行中だけ、触れた物の実行前のデータ。書き換えない
  #copies = new Map(); // id → 最後に #journal へ入れたデータ。内容が同じ間は使い回す
  #onError;

  constructor({ seed = 1, onError = (error) => console.error(error), secretRandom = secureRandom } = {}) {
    this.#random = seed >>> 0;
    this.#secretRandom = secretRandom;
    this.#onError = onError;
    this.changed = new Set(); // データが変わったか、増減した物の id。読んだ側が消す
    this.revision = 0; // 物が増減するたびに増える
    this.rules = new RuleWorld(this);
    this.partDistance = () => 0; // (id, 操作) → 物の位置から、その操作の部品までの距離。見た目を持つ側（entity-service.js）が決める
  }

  get tick() { return this.#tick; }
  get time() { return this.#tick * TICK; }
  get objects() { return this.#ordered().map(([, record]) => record.object); }
  // spawn で増やした物の種類。置いた物は undefined
  typeOf(id) { return this.#records.get(id)?.type; }
  // 置いた順の後に、増やした物を id の順で並べる
  #ordered() {
    if (!this.#order) {
      const all = [...this.#records];
      this.#order = [...all.filter(([, { type }]) => type === undefined),
        ...all.filter(([, { type }]) => type !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))];
    }
    return this.#order;
  }
  get players() { return [...this.#players.values()]; }
  object(id) {
    this.#reads?.add(id);
    return this.#records.get(id)?.object;
  }
  // run の間に読まれた物の id を reads に集める。見た目が、ほかの物の変化に合わせて更新するために使う
  #reads = null;
  watch(reads, run) {
    const outer = this.#reads;
    this.#reads = reads;
    try { return run(); } finally { this.#reads = outer; }
  }
  player(id) { return this.#players.get(id); }
  components(type) {
    return this.objects.flatMap((object) => Object.values(object.components).filter((part) => part instanceof type));
  }

  // 0以上1未満。種も共有するため、先に動かした結果と確定した結果が揃う
  random() {
    if (!this.#journal) throw new Error('world.random() はルールの中でだけ使えます');
    this.#random = (this.#random + 0x6d2b79f5) >>> 0;
    let t = this.#random;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // 決まった id の物を置く。取り除くのは unplace
  // secret に使う乱数。種を共有しないため、ほかの参加者は結果を予想できない
  secretRandom() {
    if (!this.#journal) throw new Error('world.secretRandom() はルールの中でだけ使えます');
    this.#requireHost();
    return this.#secretRandom();
  }
  #requireHost() {
    if (this.#authority) return;
    this.#needsHost = true;
    throw AWAIT_HOST;
  }
  secretOf(part) {
    if (!this.#journal && !this.#revealing) throw new Error('secret はルールと reveal() の中でだけ読めます');
    this.#requireHost();
    const { id, name } = this.#slots.get(part), record = this.#records.get(id);
    if (this.#revealing) return readonly(record.secrets[name]);
    if (!this.#secretsBefore.has(record)) this.#secretsBefore.set(record, copy(record.secrets));
    return record.secrets[name];
  }
  revealedOf(part) {
    if (this.#journal || this.#revealing) throw new Error('revealed は画面ごとに違うため、ルールの中では使えません');
    const { id, name } = this.#slots.get(part);
    return readonly(this.#revealed.get(id)?.[name] ?? null);
  }
  // Host が、この参加者に見せる内容を部品ごとに求める。reveal のない物は null
  revealFor(id, playerId) {
    const { parts } = this.#records.get(id), player = this.#players.get(playerId);
    if (!player || !parts.some(([, part]) => part.reveal)) return null;
    this.#revealing = true;
    try {
      return named(parts, (part) => {
        const value = assertSynchronous(part.reveal?.(player) ?? null, `${part.constructor.name}.reveal`, this.#onError);
        return copy(immutableData(copy(value)));
      });
    } catch (error) {
      this.#onError(error);
      return named(parts, () => null);
    } finally {
      this.#revealing = false;
    }
  }
  setRevealed(id, value) {
    if (JSON.stringify(this.#revealed.get(id)) === JSON.stringify(value ?? undefined)) return;
    if (value) this.#revealed.set(id, value); else this.#revealed.delete(id);
    this.changed.add(id);
  }
  loadRevealed(all) {
    for (const id of [...this.#revealed.keys()]) if (!Object.hasOwn(all, id)) this.setRevealed(id, null);
    for (const [id, value] of Object.entries(all)) this.setRevealed(id, value);
  }
  revealedAt(id) { return this.#revealed.get(id) ?? null; }
  // Host になるか、Host の部屋の参加者になる。参加者だった画面は secret を知らないため、
  // Host に戻ると、secret を使う物を最初の状態からやり直す
  setAuthority(authority) {
    if (authority === this.#authority) return;
    this.#authority = authority;
    this.#revealed.clear();
    if (!authority) this.#waitingSecrets.clear();
    for (const [id, record] of this.#records) {
      record.secrets = authority ? copy(record.initialSecret) : null;
      if (authority && hasSecret(record)) {
        this.#data.get(id).states = copy(record.initial);
        this.#loaded.delete(id);
      }
      this.changed.add(id);
    }
  }

  add(id, object, options) { return this.#insert(id, object, options); }
  unplace(id) {
    if (!this.#records.has(id)) return false;
    this.#detach(id);
    return true;
  }

  // 動かしている途中で増やせる種類を決める。type は class か、物を作る関数。
  // 取り消す関数を返す。取り消すと、その種類の物を片付ける
  define(type, source, { canSpawn = null, canRemove = null, room = null, collider, reach } = {}) {
    if (typeof source !== 'function') throw new Error(`${type}: class か、物を作る関数を指定してください`);
    const create = source === EntityObject || source.prototype instanceof EntityObject ? () => new source() : source;
    if (!validId(type) || type.length > 64 || type.includes('#') || this.#types.has(type))
      throw new Error(`物の種類の名前が不正か、重複しています: ${type}`);
    if (!validRoom(room)) throw new TypeError(String(type) + '.room は null または Room id で指定してください');
    const entry = { create, canSpawn, canRemove, room, collider, reach };
    this.#types.set(type, entry);
    for (const [id, data] of [...this.#waiting])
      if (data.type === type) { this.#waiting.delete(id); this.#adopt(id, data); this.#apply(id, data); this.#applySecrets(id); }
    return () => {
      if (this.#types.get(type) !== entry) return;
      for (const [id, record] of [...this.#records])
        if (record.type === type) {
          this.#waiting.set(id, this.dataFor(id));
          if (record.secrets) this.#waitingSecrets.set(id, copy(record.secrets));
          this.#detach(id);
        }
      this.#types.delete(type);
    };
  }
  #create(id, type, options = {}) {
    const parked = this.#parked.get(id);
    const definition = this.#types.get(type);
    const object = parked?.type === type ? parked.object : definition.create();
    if (!(object instanceof EntityObject)) throw new Error(String(type) + ': EntityObject を継承した class を指定してください');
    const placement = { ...options, collider: definition.collider, reach: definition.reach };
    if (!Object.hasOwn(placement, 'room')) placement.room = definition.room;
    this.#insert(id, object, placement, type);
    this.#parked.delete(id);
    return object;
  }
  get #full() { return this.#ordered().filter(([, { type }]) => type !== undefined).length >= MAX_SPAWNED; }

  // 物を増やす。ルールの中でだけ使う
  spawn(type, options = {}) {
    if (!this.#journal) reject();
    const definition = this.#types.get(type);
    if (!definition) throw new Error('define されていない種類です: ' + type);
    if (this.#full) throw new Error('増やせる物は ' + MAX_SPAWNED + ' 個までです');
    const { position, yaw, state } = options;
    const room = Object.hasOwn(options, 'room') ? options.room : definition.room;
    if (!validRoom(room)) throw new TypeError('spawn.room は null または Room id で指定してください');
    const actor = this.#actor, count = this.#counts.get(actor);
    let n = count ?? 0, id;
    do { id = type + '#' + (++n) + (actor ? '@' + actor : ''); } while (this.#records.has(id) || this.#waiting.has(id));
    const object = this.#create(id, type, { position, yaw, state, room });
    this.#counts.set(actor, n);
    this.#undo.push(() => {
      this.#detach(id);
      if (count === undefined) this.#counts.delete(actor); else this.#counts.set(actor, count);
    });
    return object;
  }
  // spawn で増やした物を取り除く。付いていた物は、その場に残る。ルールの中でだけ使う
  remove(object) {
    if (!this.#journal) reject();
    const id = object.id, record = this.#records.get(id);
    if (record?.object !== object || record.type === undefined)
      throw new Error('ルールの中で取り除けるのは、spawn で増やした物だけです');
    this.#record(id, this.#data.get(id));
    const data = this.#detach(id);
    this.#undo.push(() => this.#attach(id, record, data));
  }
  // spawn で増やした物を、付いている物ごと複製する。ルールの中でだけ使う。
  // 状態に書いた物の id は書き換えない
  clone(object, { position, yaw } = {}) {
    const copyOf = (source, parent) => {
      const { children } = source;
      const made = this.spawn(this.#records.get(source.id)?.type, { position: source.position, yaw: source.yaw, room: source.room });
      this.writableDataOf(made).states = copy(this.#data.get(source.id).states);
      const record = this.#records.get(source.id);
      if (hasSecret(record)) {
        this.#requireHost();
        this.#records.get(made.id).secrets = copy(record.secrets);
      }
      if (parent) made.attachTo(parent);
      for (const child of children) copyOf(child, made);
      return made;
    };
    const made = copyOf(object, object.parent);
    if (position) made.position = position;
    if (yaw !== undefined) made.yaw = yaw;
    return made;
  }
  // 計算し直しが終わり、もう戻らない物を手放す
  settle(mayReturn = () => false) {
    for (const id of this.#parked.keys()) if (!mayReturn(id)) this.#parked.delete(id);
  }

  #insert(id, object, { position = { x: 0, y: 0, z: 0 }, yaw = 0, state = {}, room = null, collider, reach } = {}, type) {
    if (!validId(id) || this.#records.has(id)) throw new Error(`物の id が不正か、重複しています: ${id}`);
    if (!validRoom(room)) throw new TypeError(String(id) + '.room は null または Room id で指定してください');
    if (reach !== undefined && !(reach > 0)) throw new TypeError(`${id}: reach（操作できる距離 m）は正の数で指定してください`);
    const at = pointOf(position, { name: `${id}: position`, partial: true });
    checkComponents(id, object);
    const parts = partsOf(object);
    const actions = new Map();
    for (const [, part] of parts) {
      for (const [name, spec] of Object.entries(actionsOf(part))) {
        if (isReservedAction(part, name)) throw new Error(`${id}: 操作 ${name} はCore APIのため予約されています`);
        if (actions.has(name)) throw new Error(`${id}: 操作 ${name} が重複しています`);
        if (typeof part[name] !== 'function')
          throw new Error(`${id}: 操作 ${name} のメソッドが ${part.constructor.name} にありません`);
        // 値を受け取るメソッドを、値なしで実行できるままにしない
        if (part[name].length > 1 && !spec.accepts)
          throw new Error(`${id}: 操作 ${name} は値を受け取りますが、accepts がありません。static actions に accepts: (値) => 受け取ってよいか を書いてください`);
        actions.set(name, { part, spec: { ...spec, reach: reach ?? spec.reach ?? DEFAULT_REACH } });
      }
      checkNames(id, part);
    }
    const initial = named(parts, (part) => copy(immutableData({ ...initialStateOf(part), ...(part === object && state) })));
    const initialSecret = named(parts, (part) => copy(immutableData(initialSecretOf(part))));
    this.#attach(id, { object, parts, actions, collider, initial, initialSecret, secrets: this.#authority ? copy(initialSecret) : null, type, failed: false }, {
      ...(type !== undefined && { type }),
      position: at, yaw, velocity: { x: 0, y: 0, z: 0 }, following: null, room, states: copy(initial)
    });
    try {
      void object.colliderSpec; // 当たり判定の書き間違いも、置くときに知らせる
    } catch (error) {
      this.#detach(id);
      this.#parked.delete(id);
      throw error;
    }
    return object;
  }
  #attach(id, record, data) {
    const { object, parts } = record;
    const attachedParts = [];
    try {
      object.attach(this, id);
      for (const part of Object.values(object.components)) {
        // attach 自体が例外を出した場合も、その呼び出しだけを安全に取り消せるよう先に記録する。
        attachedParts.push(part);
        part.attach(object);
      }
    } catch (error) {
      const failures = [error];
      for (const part of attachedParts.reverse()) {
        try { part.detach(object); } catch (cleanupError) { failures.push(cleanupError); }
      }
      if (object.world === this.rules) {
        try { object.attach(null); } catch (cleanupError) { failures.push(cleanupError); }
      }
      if (failures.length > 1) throw new AggregateError(failures, `${id}: EntityWorld への登録と後始末に失敗しました`);
      throw error;
    }
    for (const [name, part] of parts) this.#slots.set(part, { id, name });
    this.#records.set(id, record);
    this.#data.set(id, data);
    this.#moved(id);
  }
  #detach(id, { release = true } = {}) {
    if (release) for (const child of this.#childIds(id)) this.#release(child);
    const record = this.#records.get(id), data = this.#data.get(id);
    for (const [, part] of record.parts) this.#slots.delete(part);
    this.#records.delete(id);
    this.#data.delete(id);
    this.#copies.delete(id);
    this.#loaded.delete(id);
    record.object.attach(null);
    if (record.type !== undefined) this.#parked.set(id, record);
    this.#moved(id);
    return data;
  }
  #moved(id) {
    this.#order = null;
    this.revision++;
    this.changed.add(id);
  }

  // 世界座標での位置と向き
  #pose(id, depth = 0) {
    const data = this.#data.get(id);
    return data.parent !== undefined && depth < MAX_DEPTH && this.#data.has(data.parent)
      ? toWorld(this.#pose(data.parent, depth + 1), data) : data;
  }
  setPose(object, { position, yaw }) {
    const data = this.writableDataOf(object);
    const parent = data.parent !== undefined && this.#data.has(data.parent) ? this.#pose(data.parent) : null;
    if (!parent) { if (position) data.position = position; else data.yaw = yaw; return; }
    const local = toLocal(parent, { position: position ?? parent.position, yaw: yaw ?? 0 });
    if (position) data.position = local.position; else data.yaw = local.yaw;
  }
  colliderOf(object) { return this.#records.get(this.#slots.get(object)?.id)?.collider; }
  roomOf(part) {
    const slot = this.#slots.get(part);
    return slot ? (this.#data.get(slot.id)?.room ?? null) : null;
  }
  // Parent/child objects are one Room-scoped group. Moving any member changes
  // the scope of the whole group in the same journaled action.
  setRoom(object, room) {
    if (!this.#journal) reject();
    if (!validRoom(room)) throw new TypeError('EntityObject.room は null または Room id で指定してください');
    const slot = this.#slots.get(object);
    if (!slot || this.#records.get(slot.id)?.object !== object)
      throw new Error('置かれていないEntityのRoomは変更できません');
    let root = object;
    while (root.parent) root = root.parent;
    const pending = [root];
    while (pending.length) {
      const current = pending.pop();
      const data = this.#data.get(current.id);
      for (const child of this.childrenOf(current)) pending.push(child);
      if ((data.room ?? null) === (room ?? null)) continue;
      this.#record(current.id, data);
      data.room = room ?? null;
      this.#loaded.delete(current.id);
      this.changed.add(current.id);
    }
  }

  #childIds(id) {
    return this.#ordered().filter(([child]) => this.#data.get(child).parent === id).map(([child]) => child);
  }
  childrenOf(object) { return this.#childIds(object.id).map((id) => this.object(id)); }
  ridersOf(object) {
    const aboard = (id) => {
      for (let at = this.object(id); at; at = at.parent) if (at === object) return true;
      return false;
    };
    return this.players.filter(({ pose }) => pose?.ride && aboard(pose.ride.id));
  }
  parentOf(object) { return this.object(this.#data.get(object.id).parent) ?? null; }
  // 親から外し、見えている位置に残す
  #release(id) {
    const data = this.#data.get(id);
    if (this.#journal) this.#record(id, data);
    const { position: { x, y, z }, yaw } = this.#pose(id);
    delete data.parent;
    Object.assign(data, { position: { x, y, z }, yaw });
    this.#loaded.delete(id);
    this.changed.add(id);
  }
  setParent(object, parent) {
    const data = this.writableDataOf(object), { id } = object;
    if (parent === null) { if (data.parent !== undefined) this.#release(id); return; }
    if (parent?.world !== this.rules) throw new Error('付ける先の物が置かれていません');
    const room = this.#data.get(parent.id)?.room ?? null;
    if ((data.room ?? null) !== null && data.room !== room)
      throw new Error('異なるRoomの物同士は、親子としてまとめられません');
    let depth = 1;
    for (let at = parent; at; at = at.parent)
      if (at === object || ++depth > MAX_DEPTH) throw new Error('物を自分自身に付けるか、段数が多すぎます');
    const local = toLocal(this.#pose(parent.id), this.#pose(id));
    if (room !== null && data.room !== room) {
      delete data.parent; // 前の親を巻き込まない
      this.setRoom(object, room); // Roomを決めていない物は、付いた先のRoomに属する
    }
    Object.assign(data, local, { parent: parent.id, following: null });
  }

  // 物・部品のゲッターが使う。ルールの外では読み取り専用になる
  dataOf(part) {
    const slot = this.#slots.get(part);
    this.#reads?.add(slot.id);
    const data = this.#data.get(slot.id);
    if (this.#journal) this.#record(slot.id, data);
    const seen = this.#journal ? (value) => value : readonly;
    // 付いている物の position は計算した値のため、中の x などを直接は書き換えられない
    const pose = data.parent === undefined ? null : this.#pose(slot.id);
    return {
      position: pose ? Object.freeze({ ...pose.position }) : seen(data.position), velocity: seen(data.velocity), yaw: (pose ?? data).yaw,
      following: seen(data.following), state: seen(data.states[slot.name])
    };
  }
  writableDataOf(part) {
    if (!this.#journal) reject();
    const { id } = this.#slots.get(part);
    const data = this.#data.get(id);
    this.#record(id, data);
    return data;
  }
  #record(id, data) {
    if (this.#journal.has(id)) return;
    if (!sameData(this.#copies.get(id), data)) this.#copies.set(id, copy(data));
    this.#journal.set(id, this.#copies.get(id));
  }

  // この参加者に案内する操作。[{ id, object, part, name, spec }]
  *actionsFor(playerId) {
    const player = this.#players.get(playerId);
    if (!player) return;
    for (const [id, { object, actions }] of this.#records) {
      if (object.room !== null && object.room !== (player.pose?.room ?? null)) continue;
      for (const [name, { part, spec }] of actions)
        if (!spec.accepts && spec.when?.(part, player) !== false) yield { id, object, part, name, spec };
    }
  }
  // 物の操作 { part, spec }。なければ undefined
  actionOf(id, name) {
    return this.#records.get(id)?.actions.get(name);
  }
  // この参加者が今その操作を使えるか（when の条件）
  offers(playerId, id, name) {
    const player = this.#players.get(playerId), entry = this.actionOf(id, name);
    return Boolean(player && entry && entry.spec.when?.(entry.part, player) !== false);
  }
  // ルールを動かす。途中で失敗したら、触れた物を動かす前へ戻す
  #run(rule, actor = '') {
    const random = Math.random;
    const seed = this.#random;
    const journal = this.#journal = new Map();
    this.#actor = actor;
    this.#undo = [];
    this.#secretsBefore = new Map();
    this.#needsHost = false;
    Math.random = () => { throw new Error('ルールでは Math.random() の代わりに world.random() を使ってください'); };
    try {
      const result = assertSynchronous(
        rule(),
        'EntityWorld の操作・tick・playerLeft',
        this.#onError
      );
      if (this.#needsHost) throw AWAIT_HOST;
      for (const { secrets } of this.#secretsBefore.keys()) immutableData(secrets);
      // 読んだだけの物は、変わったことにしない（毎刻み動く tick が状態を読むだけで、表示の更新と送信が続くため）
      for (const [id, before] of journal) {
        if (!this.#data.has(id) || sameData(before, this.#data.get(id))) continue;
        immutableData(this.#data.get(id));
        this.#loaded.delete(id);
        this.changed.add(id);
      }
      // state へ同じ値を入れたとき、後の secret の変更が state に現れないよう切り離す
      for (const record of this.#secretsBefore.keys()) {
        record.secrets = copy(record.secrets);
        if (record.object.id) this.changed.add(record.object.id);
      }
      return result;
    } catch (error) {
      for (const undo of this.#undo.reverse()) undo();
      for (const [id, data] of journal) if (this.#data.has(id)) this.#data.set(id, copy(data));
      for (const [record, secrets] of this.#secretsBefore) record.secrets = secrets;
      this.#random = seed;
      throw this.#needsHost ? AWAIT_HOST : error;
    } finally {
      Math.random = random;
      this.#journal = null;
    }
  }

  // 操作を実行する。{ ok: true } か { ok: false, reason }
  // 物を増やす { spawn: 種類, position?, yaw?, state? } と、取り除く { remove: id } も同じ手順で行う
  perform(playerId, { id, name, value = null, ...change } = {}) {
    const refused = (reason) => ({ ok: false, reason });
    const player = this.#players.get(playerId);
    if (player && change.spawn !== undefined) return this.#performSpawn(player, change);
    if (player && change.remove !== undefined) return this.#performRemove(player, change.remove);
    const entry = this.#records.get(id)?.actions.get(name);
    if (!player || !entry) return refused('object.unavailable');
    const { part, spec } = entry;
    const object = this.#records.get(id)?.object;
    if (object.room !== null && object.room !== (player.pose?.room ?? null)) return refused('object.wrong-room');
    if (!spec.accepts && value !== null) return refused('object.unavailable');
    const { reach } = spec;
    if (reach !== Infinity) {
      const at = this.#pose(id).position;
      const from = player.position;
      if (!from || Math.hypot(from.x - at.x, from.y - at.y, from.z - at.z) > reach + this.partDistance(id, name) + REACH_MARGIN)
        return refused('object.too-far');
    }
    return this.#attempt(() => {
      if (spec.accepts && assertSynchronous(spec.accepts(value), `${name}.accepts`, this.#onError) !== true)
        return refused('object.unavailable');
      const result = this.#run(() => part[name](player, value), playerId);
      return result instanceof Refusal ? refused(result.reason) : { ok: true };
    });
  }
  #attempt(perform) {
    try {
      return perform();
    } catch (error) {
      if (error === AWAIT_HOST) return { ok: false, deferred: true };
      this.#onError(error);
      return { ok: false, reason: 'object.failed' };
    }
  }
  #performSpawn(player, change) {
    const { spawn: type, position = { x: 0, y: 0, z: 0 }, yaw = 0, state } = change;
    const entry = this.#types.get(type);
    const room = Object.hasOwn(change, 'room') ? change.room : (entry?.room ?? null);
    if (!entry || !validRoom(room) || (room !== null && room !== (player.pose?.room ?? null)) ||
      !finite(position) || Object.values(position).some((n) => Math.abs(n) > MAX_COORDINATE) || !Number.isFinite(yaw) ||
      (state !== undefined && (state === null || typeof state !== 'object' || Array.isArray(state))))
      return { ok: false, reason: room !== null && room !== (player.pose?.room ?? null) ? 'object.wrong-room' : 'object.unavailable' };
    if (this.#full) return { ok: false, reason: 'object.too-many' };
    return this.#attempt(() => {
      // 状態を指定した要求は、canSpawn で確かめる種類だけ受け付ける
      if (entry.canSpawn
        ? assertSynchronous(entry.canSpawn(player, { position, yaw, state, room }), type + '.canSpawn', this.#onError) !== true
        : state !== undefined)
        return { ok: false, reason: 'object.unavailable' };
      const object = this.#run(() => {
        const made = this.spawn(type, { position, yaw, state, room });
        const known = initialStateOf(made);
        for (const key of Object.keys(state ?? {}))
          if (!Object.hasOwn(known, key)) throw new Error(type + ': 状態 ' + key + ' は static state にありません');
        return made;
      }, player.id);
      return { ok: true, id: object.id };
    });
  }
  #performRemove(player, id) {
    const record = this.#records.get(id);
    if (record?.type === undefined) return { ok: false, reason: 'object.unavailable' };
    if (record.object.room !== null && record.object.room !== (player.pose?.room ?? null))
      return { ok: false, reason: 'object.wrong-room' };
    return this.#attempt(() => {
      const canRemove = this.#types.get(record.type).canRemove;
      if (canRemove && assertSynchronous(canRemove(record.object, player), `${record.type}.canRemove`, this.#onError) === false)
        return { ok: false, reason: 'object.unavailable' };
      this.#run(() => this.remove(record.object), player.id);
      return { ok: true };
    });
  }

  join(id, pose = null) {
    if (!this.#players.has(id)) this.#players.set(id, new Player(id));
    const player = this.#players.get(id);
    if (pose) player.pose = pose.ride && pose.position && this.#data.has(pose.ride.id) ? rideAlong(pose, this.#pose(pose.ride.id)) : pose;
    return player;
  }
  leave(id) {
    const player = this.#players.get(id);
    if (!player) return;
    for (const [key, record] of this.#ordered()) {
      if (this.#records.get(key) !== record) continue;
      const { object, parts } = record;
      const held = object.following?.player === id;
      if (!held && !parts.some(([, part]) => part.playerLeft)) continue;
      this.#guarded(object.id, () => {
        if (held) object.follow(null);
        for (const [, part] of parts) if (this.#slots.has(part)) part.playerLeft?.(player);
      });
    }
    this.#players.delete(id);
    if (![...this.#records.keys(), ...this.#waiting.keys()].some((key) => key.endsWith(`@${id}`))) this.#counts.delete(id);
  }

  // 保存から復元したことを、物と部品へ知らせる
  restored() {
    for (const [id, record] of this.#ordered()) {
      if (this.#records.get(id) !== record || !record.parts.some(([, part]) => part.restored)) continue;
      this.#guarded(id, () => {
        for (const [, part] of record.parts) if (this.#slots.has(part)) part.restored?.();
      });
    }
  }

  // 1つの物の失敗で、ほかの物を止めない。失敗は物ごとに一度だけ知らせる
  #guarded(id, rule) {
    try {
      this.#run(rule);
    } catch (error) {
      if (error === AWAIT_HOST) return;
      const record = this.#records.get(id);
      if (!record.failed) this.#onError(error);
      record.failed = true;
    }
  }

  #awake({ object, parts }) {
    return object.following !== null || parts.some(([, part]) => part.tick && (part.awake?.() ?? true));
  }
  // 動いている物があるか。なければ step は不要
  get awake() {
    for (const record of this.#records.values()) if (this.#awake(record)) return true;
    return false;
  }
  isAwake(id) { return this.#awake(this.#records.get(id)); }

  // 動いている物がない間の経過時間だけを進める
  elapse(ticks) { this.#tick += ticks; }

  // 1刻み進める。inputs: [{ player, pose?, actions? }]。操作の結果を返す
  step(inputs = []) {
    const results = [];
    for (const { player, pose, actions = [] } of inputs) {
      this.join(player, pose);
      for (const action of actions) results.push({ player, action, ...this.perform(player, action) });
    }
    for (const [id, record] of this.#ordered()) {
      if (this.#records.get(id) !== record || !this.#awake(record)) continue;
      const { object, parts } = record;
      this.#guarded(id, () => {
        this.#follow(object);
        for (const [, part] of parts) if (this.#slots.has(part) && part.tick && (part.awake?.() ?? true)) part.tick(TICK);
      });
    }
    this.#tick++;
    return results;
  }
  #follow(object) {
    const target = object.following;
    const pose = target && this.#players.get(target.player)?.pose;
    const point = pose?.points[target.point];
    if (!point) return;
    object.position = followPosition(point, pose.yaw, target);
    object.yaw = pose.yaw;
    // 持っている人が別のRoomへ移ると、物も移る。Roomを決めていない物は、そのままにする
    if (object.room !== null && pose.room && object.room !== pose.room) object.room = pose.room;
  }

  dataFor(id) { return copy(this.#data.get(id)); }
  get seed() { return this.#random; }
  get counts() { return Object.fromEntries(this.#counts); }

  // 全データ。保存・計算し直しで同じ形を使う。Host の保存には secret も含む
  save() {
    const secrets = this.#authority ? Object.fromEntries([...this.#waitingSecrets,
      ...[...this.#records].filter(([, record]) => hasSecret(record))
        .map(([id, record]) => [id, record.secrets])]) : {};
    return copy({
      ...(Object.keys(secrets).length && { secrets }),
      tick: this.#tick, random: this.#random, counts: this.counts,
      objects: Object.fromEntries([...this.#data, ...this.#waiting]),
      players: Object.fromEntries([...this.#players].map(([id, player]) => [id, player.pose]))
    });
  }
  // 増やした物はデータに合わせて増減する。置いていない物のデータは無視し、
  // 形の合わないデータは読まずに今の状態を保つ
  load({ tick, random, counts = {}, objects, secrets = {}, players }) {
    this.#tick = tick;
    this.#random = random;
    this.#counts = new Map(Object.entries(counts));
    this.#waiting.clear();
    this.#waitingSecrets = new Map(this.#authority ? Object.entries(copy(secrets)) : []);
    for (const [id, { type }] of [...this.#records])
      if (type !== undefined && !Object.hasOwn(objects, id)) this.#detach(id, { release: false });
    for (const [id, data] of Object.entries(objects)) this.#adopt(id, data);
    for (const id of this.#records.keys()) if (Object.hasOwn(objects, id)) this.#apply(id, objects[id]);
    if (this.#authority) for (const id of this.#records.keys()) if (Object.hasOwn(objects, id)) this.#applySecrets(id);
    for (const id of this.#waitingSecrets.keys()) if (!this.#waiting.has(id)) this.#waitingSecrets.delete(id);
    this.#players = new Map(Object.entries(players).map(([id, pose]) => [id, new Player(id, pose && copy(pose))]));
  }
  #adopt(id, data) {
    if (typeof data?.type !== 'string' || this.#records.has(id)) return;
    if (!this.#types.has(data.type)) { this.#waiting.set(id, copy(data)); return; }
    try { this.#create(id, data.type); } catch (error) { this.#onError(error); }
  }
  #applySecrets(id) {
    const record = this.#records.get(id), secrets = this.#waitingSecrets.get(id);
    this.#waitingSecrets.delete(id);
    if (!record || !this.#authority) return;
    record.secrets = filled(secrets && namedFits(secrets, record.initialSecret) ? secrets : {}, record.initialSecret);
    this.changed.add(id);
  }
  #apply(id, data) {
    const record = this.#records.get(id);
    if (!record || !data || this.#loaded.get(id) === data) return;
    if (!fits(data, record)) {
      if (!record.failed) this.#onError(new Error(`${id}: 受け取った状態の形が、この版の定義と合いません`));
      record.failed = true;
      return;
    }
    this.#data.set(id, { ...copy(data), states: filled(data.states, record.initial) });
    this.#loaded.set(id, data);
    this.changed.add(id);
  }

  // 保存した内容を、何も変えずに確かめる。使えなければ理由付きのエラーにする
  check({ tick, random, counts = {}, objects, secrets = {} } = {}) {
    const fail = (reason) => { throw new Error(`保存した内容を復元できません: ${reason}`); };
    if (!Number.isSafeInteger(tick) || !Number.isInteger(random) || !isPlain(objects) || !validCounts(counts) || !isPlain(secrets)) fail('形式が不正です');
    for (const [id, data] of Object.entries(objects)) {
      let own = this.#records.get(id);
      if (!own && data?.type === undefined) continue;
      if (!own) {
        const type = this.#types.get(data.type);
        if (!type) { if (typeof data.type !== 'string') fail(id); continue; }
        const parts = partsOf(type.create());
        own = { type: data.type, initial: named(parts, initialStateOf), initialSecret: named(parts, initialSecretOf) };
      }
      if (!validId(id) || !fits(data, own)) fail(id);
      if (Object.hasOwn(secrets, id) && !namedFits(secrets[id], own.initialSecret)) fail(`${id} の secret`);
      if (!parentsEnd(objects, id)) fail(`${id} の付いている先`);
    }
  }
}
