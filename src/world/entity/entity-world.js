// 物の状態を持ち、ルールを1刻みずつ進める。
// 全データを save / load できるため、確定した状態へ戻して計算し直せる（entity-session.js）。
import { immutableData, validId } from '../world-data.js';
import { actionsOf, initialStateOf, Refusal } from './entity-object.js';

export const TICK = 1 / 30;
export const DEFAULT_REACH = 1.6;
// 案内を出した位置と操作が届いた位置のずれを許す距離
const REACH_MARGIN = 1;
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

// following の offset を含めた位置
export function followPosition(point, yaw, { right = 0, up = 0, forward = 0 }) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  return { x: point.x + sin * forward - cos * right, y: point.y + up, z: point.z + cos * forward + sin * right };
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
function fits(data, own) {
  return finite(data?.position) && finite(data.velocity) && Number.isFinite(data.yaw) &&
    (data.following === null || typeof data.following?.player === 'string') &&
    Array.isArray(data.states) && data.states.length === own.states.length &&
    data.states.every((state, i) => state && typeof state === 'object' &&
      Object.keys(own.initial[i]).every((key) => Object.hasOwn(state, key)));
}

export class EntityWorld {
  #records = new Map(); // id → { object, parts, actions, initial, states, failed }
  #data = new Map(); // id → 共有・保存するデータ
  #slots = new Map(); // 物または部品 → { id, index }
  #players = new Map();
  #tick = 0;
  #random;
  #loaded = new Map(); // id → 最後に load で当てたデータ。以後に変えていなければ、当て直しを省く
  #journal = null; // ルールの実行中だけ、触れた物の実行前のデータ
  #onError;

  constructor({ seed = 1, onError = (error) => console.error(error) } = {}) {
    this.#random = seed >>> 0;
    this.#onError = onError;
    this.changed = new Set(); // データが変わった可能性のある物の id。読んだ側が消す
  }

  get tick() { return this.#tick; }
  get time() { return this.#tick * TICK; }
  get objects() { return [...this.#records.values()].map((record) => record.object); }
  get players() { return [...this.#players.values()]; }
  object(id) { return this.#records.get(id)?.object; }
  player(id) { return this.#players.get(id); }
  components(type) {
    return this.objects.map((object) => object.component(type)).filter(Boolean);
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

  add(id, object, { position = {}, yaw = 0, state = {} } = {}) {
    if (!validId(id) || this.#records.has(id)) throw new Error(`物の id が不正か、重複しています: ${id}`);
    const parts = [object, ...object.components];
    const actions = new Map();
    for (const part of parts)
      for (const [name, spec] of Object.entries(actionsOf(part))) {
        if (actions.has(name)) throw new Error(`${id}: 操作 ${name} が重複しています`);
        if (typeof part[name] !== 'function')
          throw new Error(`${id}: 操作 ${name} のメソッドが ${part.constructor.name} にありません`);
        actions.set(name, { part, spec });
      }
    const initial = parts.map((part) => copy(immutableData({ ...initialStateOf(part), ...(part === object && state) })));
    const { x = 0, y = 0, z = 0 } = position;
    object.attach(this, id);
    for (const part of object.components) part.attach(object);
    parts.forEach((part, index) => { this.#slots.set(part, { id, index }); });
    this.#records.set(id, { object, parts, actions, initial, states: initial, failed: false });
    this.#data.set(id, { position: { x, y, z }, yaw, velocity: { x: 0, y: 0, z: 0 }, following: null, states: copy(initial) });
    this.changed.add(id);
    return object;
  }
  remove(id) {
    const record = this.#records.get(id);
    if (!record) return false;
    for (const part of record.parts) this.#slots.delete(part);
    this.#records.delete(id);
    this.#data.delete(id);
    this.#loaded.delete(id);
    this.changed.delete(id);
    record.object.attach(null);
    return true;
  }

  // 物・部品のゲッターが使う。ルールの外では読み取り専用になる
  dataOf(part) {
    const slot = this.#slots.get(part);
    const data = this.#data.get(slot.id);
    if (this.#journal) this.#record(slot.id, data);
    const seen = this.#journal ? (value) => value : readonly;
    return {
      position: seen(data.position), velocity: seen(data.velocity), yaw: data.yaw,
      following: seen(data.following), state: seen(data.states[slot.index])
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
    if (!this.#journal.has(id)) this.#journal.set(id, copy(data));
  }

  // この参加者に案内する操作。[{ id, object, part, name, spec }]
  *actionsFor(playerId) {
    const player = this.#players.get(playerId);
    if (!player) return;
    for (const [id, { object, actions }] of this.#records)
      for (const [name, { part, spec }] of actions)
        if (!spec.accepts && spec.when?.(part, player) !== false) yield { id, object, part, name, spec };
  }

  // ルールを動かす。途中で失敗したら、触れた物を動かす前へ戻す
  #run(rule) {
    const random = Math.random;
    const seed = this.#random;
    const journal = this.#journal = new Map();
    Math.random = () => { throw new Error('ルールでは Math.random() の代わりに world.random() を使ってください'); };
    try {
      const result = rule();
      for (const id of journal.keys()) {
        immutableData(this.#data.get(id));
        this.#loaded.delete(id);
        this.changed.add(id);
      }
      return result;
    } catch (error) {
      for (const [id, data] of journal) this.#data.set(id, data);
      this.#random = seed;
      throw error;
    } finally {
      Math.random = random;
      this.#journal = null;
    }
  }

  // 操作を実行する。{ ok: true } か { ok: false, reason }
  perform(playerId, { id, name, value = null } = {}) {
    const refused = (reason) => ({ ok: false, reason });
    const player = this.#players.get(playerId);
    const entry = this.#records.get(id)?.actions.get(name);
    if (!player || !entry) return refused('object.unavailable');
    const { part, spec } = entry;
    if (spec.accepts ? spec.accepts(value) !== true : value !== null) return refused('object.unavailable');
    const reach = spec.reach ?? DEFAULT_REACH;
    if (reach !== Infinity) {
      const at = this.#data.get(id).position;
      const from = player.position;
      if (!from || Math.hypot(from.x - at.x, from.y - at.y, from.z - at.z) > reach + REACH_MARGIN)
        return refused('object.too-far');
    }
    try {
      const result = this.#run(() => part[name](player, value));
      return result instanceof Refusal ? refused(result.reason) : { ok: true };
    } catch (error) {
      this.#onError(error);
      return refused('object.failed');
    }
  }

  join(id, pose = null) {
    if (!this.#players.has(id)) this.#players.set(id, new Player(id));
    const player = this.#players.get(id);
    if (pose) player.pose = pose;
    return player;
  }
  leave(id) {
    const player = this.#players.get(id);
    if (!player) return;
    for (const { object, parts } of this.#records.values()) {
      const held = object.following?.player === id;
      if (!held && !parts.some((part) => part.playerLeft)) continue;
      this.#guarded(object.id, () => {
        if (held) object.follow(null);
        for (const part of parts) part.playerLeft?.(player);
      });
    }
    this.#players.delete(id);
  }

  // 1つの物の失敗で、ほかの物を止めない。失敗は物ごとに一度だけ知らせる
  #guarded(id, rule) {
    try {
      this.#run(rule);
    } catch (error) {
      const record = this.#records.get(id);
      if (!record.failed) this.#onError(error);
      record.failed = true;
    }
  }

  #awake({ object, parts }) {
    return object.following !== null || parts.some((part) => part.tick && (part.awake?.() ?? true));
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
    for (const [id, record] of this.#records) {
      if (!this.#awake(record)) continue;
      const { object, parts } = record;
      this.#guarded(id, () => {
        this.#follow(object);
        for (const part of parts) if (part.tick && (part.awake?.() ?? true)) part.tick(TICK);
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
  }

  dataFor(id) { return copy(this.#data.get(id)); }
  get seed() { return this.#random; }

  // 全データ。保存・途中参加・計算し直しで同じ形を使う
  save() {
    return copy({
      tick: this.#tick, random: this.#random, objects: Object.fromEntries(this.#data),
      players: Object.fromEntries([...this.#players].map(([id, player]) => [id, player.pose]))
    });
  }
  // 置いていない物のデータは無視し、形の合わないデータは読まずに今の状態を保つ
  load({ tick, random, objects, players }) {
    this.#tick = tick;
    this.#random = random;
    for (const [id, record] of this.#records) {
      const data = Object.hasOwn(objects, id) ? objects[id] : null;
      if (!data || this.#loaded.get(id) === data) continue;
      if (!fits(data, record)) {
        if (!record.failed) this.#onError(new Error(`${id}: 受け取った状態の形が、この版の定義と合いません`));
        record.failed = true;
        continue;
      }
      this.#data.set(id, copy(data));
      this.#loaded.set(id, data);
      this.changed.add(id);
    }
    this.#players = new Map(Object.entries(players).map(([id, pose]) => [id, new Player(id, pose && copy(pose))]));
  }
}
