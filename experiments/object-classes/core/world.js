// 物の状態を持ち、ルールを1刻みずつ進める。
// 全データを save / load できるため、Client は確定状態へ戻して計算し直せる。
import { immutableData, validId } from '../../../src/world/world-data.js';
import { actionsOf, initialStateOf } from './entity.js';
import { Refusal } from './refusal.js';

export const TICK = 1 / 30;
const DEFAULT_REACH = 2.5;
const copy = (value) => JSON.parse(JSON.stringify(value));

// ルールの外から見せる状態。書き換えると、その場で理由付きのエラーにする
const views = new WeakMap();
const reject = () => {
  throw new Error('状態はルールの外から変更できません。操作として実行してください');
};
function readonly(value) {
  if (value === null || typeof value !== 'object') return value;
  if (!views.has(value))
    views.set(value, new Proxy(value, {
      get: (target, key) => readonly(target[key]),
      set: reject, deleteProperty: reject, defineProperty: reject, setPrototypeOf: reject
    }));
  return views.get(value);
}

export class Player {
  constructor(id) {
    this.id = id;
    this.pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: {} };
  }
  get position() { return this.pose.position; }
  get forward() { return { x: Math.sin(this.pose.yaw), y: 0, z: Math.cos(this.pose.yaw) }; }
  // 追従先として使える参照。点の名前は、姿勢を送る側が決める
  point(name) { return { player: this.id, point: name }; }
}

export class World {
  #objects = new Map(); // id → { object, parts, actions }
  #data = new Map(); // id → 共有・保存するデータ
  #slots = new Map(); // 物または部品 → { id, index }
  #players = new Map();
  #tick = 0;
  #random;
  #running = false;

  constructor({ colliders = [], seed = 1 } = {}) {
    this.colliders = colliders;
    this.#random = seed >>> 0;
  }

  get tick() { return this.#tick; }
  get time() { return this.#tick * TICK; }
  get objects() { return [...this.#objects.values()].map((record) => record.object); }
  get players() { return [...this.#players.values()]; }
  object(id) { return this.#objects.get(id)?.object; }
  player(id) { return this.#players.get(id); }
  components(type) {
    return this.objects.map((object) => object.component(type)).filter(Boolean);
  }

  // 0以上1未満。種も共有するため、先に動かした結果と Host の結果が揃う
  random() {
    if (!this.#running) throw new Error('world.random() はルールの中でだけ使えます');
    this.#random = (this.#random + 0x6d2b79f5) >>> 0;
    let t = this.#random;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  add(id, object, { position = [0, 0, 0], yaw = 0 } = {}) {
    if (!validId(id) || this.#objects.has(id)) throw new Error(`物の id が不正か、重複しています: ${id}`);
    const parts = [object, ...object.components];
    const actions = new Map();
    for (const part of parts)
      for (const [name, spec] of Object.entries(actionsOf(part))) {
        if (actions.has(name)) throw new Error(`${id}: 操作 ${name} が重複しています`);
        if (typeof part[name] !== 'function')
          throw new Error(`${id}: 操作 ${name} のメソッドが ${part.constructor.name} にありません`);
        actions.set(name, { part, spec });
      }
    const states = parts.map((part) => copy(immutableData(initialStateOf(part))));
    const [x, y, z] = position;
    object.place(this, id);
    for (const part of object.components) part.attach(object);
    parts.forEach((part, index) => this.#slots.set(part, { id, index }));
    this.#objects.set(id, { object, parts, actions });
    this.#data.set(id, { position: { x, y, z }, yaw, velocity: { x: 0, y: 0, z: 0 }, following: null, states });
    return object;
  }

  // 物・部品のゲッターが使う。ルールの外では読み取り専用になる
  dataOf(part) {
    const slot = this.#slots.get(part);
    const data = this.#data.get(slot.id);
    const seen = (value) => (this.#running ? value : readonly(value));
    return {
      position: seen(data.position), velocity: seen(data.velocity), yaw: data.yaw,
      following: seen(data.following), state: seen(data.states[slot.index])
    };
  }
  writableDataOf(part) {
    if (!this.#running) reject();
    return this.#data.get(this.#slots.get(part).id);
  }

  // 今この人が実行できる操作。[{ object, name, label }]
  actionsFor(playerId) {
    const player = this.#players.get(playerId);
    if (!player) return [];
    const list = [];
    for (const [id, { actions }] of this.#objects)
      for (const [name, { part, spec }] of actions) {
        if (!this.#reaches(player, id, spec) || spec.when?.(part, player) === false) continue;
        list.push({ object: id, name, label: spec.label ?? name, needsValue: Boolean(spec.accepts) });
      }
    return list;
  }

  #reaches(player, id, spec) {
    const { x, z } = this.#data.get(id).position;
    return Math.hypot(player.position.x - x, player.position.z - z) <= (spec.reach ?? DEFAULT_REACH);
  }

  // ルールを動かす。途中で失敗したら、動かす前の状態へ戻す
  #run(rule) {
    const before = this.save();
    const random = Math.random;
    this.#running = true;
    Math.random = () => { throw new Error('ルールでは Math.random() の代わりに world.random() を使ってください'); };
    try {
      const result = rule();
      for (const data of this.#data.values()) immutableData(data);
      return result;
    } catch (error) {
      this.load(before);
      throw error;
    } finally {
      Math.random = random;
      this.#running = false;
    }
  }

  // 操作を実行する。{ ok: true } か { ok: false, code, error? }
  perform(playerId, { object, name, value = null } = {}) {
    const player = this.#players.get(playerId);
    const entry = this.#objects.get(object)?.actions.get(name);
    const refused = (code, error) => ({ ok: false, code, ...(error && { error }) });
    if (!player) return refused('unknown-player');
    if (!entry) return refused('unknown-action');
    const { part, spec } = entry;
    if (spec.accepts ? spec.accepts(value) !== true : value !== null) return refused('invalid-value');
    if (!this.#reaches(player, object, spec)) return refused('too-far');
    try {
      const result = this.#run(() => part[name](player, value));
      return result instanceof Refusal ? refused(result.code) : { ok: true };
    } catch (error) {
      return refused('rule-error', error);
    }
  }

  join(id) {
    if (!this.#players.has(id)) this.#players.set(id, new Player(id));
    return this.#players.get(id);
  }
  leave(id) {
    const player = this.#players.get(id);
    if (!player) return;
    this.#run(() => {
      for (const { object, parts } of this.#objects.values()) {
        if (object.following?.player === id) object.follow(null);
        for (const part of parts) part.playerLeft?.(player);
      }
    });
    this.#players.delete(id);
  }

  // 1刻み進める。inputs: [{ player, pose?, actions? }]。断った操作を返す
  step(inputs = []) {
    const refusals = [];
    for (const { player: id, pose, actions = [] } of inputs) {
      const player = this.join(id);
      if (pose) player.pose = pose;
      for (const action of actions) {
        const result = this.perform(id, action);
        if (!result.ok) refusals.push({ player: id, object: action?.object, name: action?.name, ...result });
      }
    }
    this.#run(() => {
      this.#moveFollowers();
      for (const { object, parts } of this.#objects.values()) {
        for (const part of parts.slice(1)) part.tick?.(TICK);
        object.tick?.(TICK);
      }
      this.#tick++;
    });
    return refusals;
  }

  #moveFollowers() {
    for (const { object } of this.#objects.values()) {
      const target = object.following;
      const player = target && this.#players.get(target.player);
      const point = player?.pose.points[target.point];
      if (!point) continue;
      object.position = point;
      object.yaw = player.pose.yaw;
    }
  }

  // 全データ。保存・途中参加・計算し直しで同じ形を使う
  save() {
    return copy({
      tick: this.#tick, random: this.#random,
      objects: Object.fromEntries(this.#data),
      players: Object.fromEntries([...this.#players].map(([id, player]) => [id, player.pose]))
    });
  }
  load(saved) {
    const { tick, random, objects, players } = copy(saved);
    for (const id of this.#objects.keys())
      if (!objects[id] || objects[id].states.length !== this.#data.get(id).states.length)
        throw new Error(`保存データが World の定義と合いません: ${id}`);
    this.#tick = tick;
    this.#random = random;
    for (const id of this.#objects.keys()) this.#data.set(id, objects[id]);
    this.#players = new Map(Object.entries(players).map(([id, pose]) => {
      const player = new Player(id);
      player.pose = pose;
      return [id, player];
    }));
  }
}
