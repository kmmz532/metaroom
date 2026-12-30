import { Component } from '../../world/entity/entity-object.js';
import { Rolling } from './rolling.js';

// 手に持つ・置く・投げる
// 持っている間は、腕を前へ出して握る姿勢になり、物は手のひらに合う。持てる物は1つで、別の物を持つと前の物は置く
//   offset : 手のひらからのずれ { right?, up?, forward? }（m）
//   turn   : 持っている間の傾き [x, y, z]（ラジアン）。置くときと持つときで向きが違う物（鍵・傘など）に使う
//   arm    : false で、腕の姿勢を変えない（専用の動きを付ける物に使う）
//   surface: (position) => 置いたときの物の高さ（m）。全員の画面で同じ値を返すこと。
//            省略すると、置いた人の足元の高さ。null なら手を離した高さのまま。Rolling を付けた物は、手から落ちる
// 持ったまま離れた人の物も、同じように置く
export class Holdable extends Component {
  static state = { heldBy: null };
  static actions = {
    pickUp: { label: 'object.pickUp', when: (part) => part.state.heldBy === null },
    putDown: { label: 'object.putDown', when: (part, player) => part.state.heldBy === player.id },
    throw: { label: 'object.throw', when: (part, player) => part.throwSpeed > 0 && part.state.heldBy === player.id }
  };

  constructor({ throwSpeed = 0, throwLift = 3.8, offset, turn, surface, arm = true } = {}) {
    super();
    Object.assign(this, { throwSpeed, throwLift, offset, turn, surface, arm });
  }

  pickUp(player) {
    if (this.state.heldBy) return this.refuse('object.held');
    this.world.components(Holdable).find((part) => part.state.heldBy === player.id)?.putDown(player);
    this.state.heldBy = player.id;
    this.object.velocity = { x: 0, y: 0, z: 0 };
    this.#grip(player.point('rightHand'));
  }
  #grip(point) { this.object.follow(point, { ...this.offset, turn: this.turn, arm: this.arm }); }
  // 持ち方は保存した値でなく、今の指定に従う
  restored() {
    if (this.state.heldBy && this.object.following) this.#grip(this.object.following);
  }
  putDown(player) {
    if (this.state.heldBy !== player.id) return this.refuse('object.notHeld');
    this.release();
    this.settle(player);
    Carrier.load(this.object);
  }
  throw(player) {
    if (this.state.heldBy !== player.id) return this.refuse('object.notHeld');
    this.release();
    const { x, z } = player.forward;
    this.object.velocity = { x: x * this.throwSpeed, y: this.throwLift, z: z * this.throwSpeed };
  }
  playerLeft(player) {
    if (this.state.heldBy !== player.id) return;
    this.release();
    this.settle(player);
    Carrier.load(this.object);
  }
  settle(player) {
    const { object, surface } = this;
    if (surface === null || object.component(Rolling)) return;
    const { x, y, z } = object.position;
    object.position = { x, y: surface ? surface({ x, y, z }) : player.position?.y ?? y, z };
  }
  release() {
    this.state.heldBy = null;
    this.object.follow(null);
  }
}

// 上や中に置いた物を、一緒に運ぶ。電車・昇降機・台車・盆など、動く物に付ける
//   size: 物を受け取る範囲の [幅, 高さ, 奥行き]（m）
//   at  : 範囲の床の中央の [x, y, z]。運ぶ物の位置と向きを基準にする
// 物を持って近くに立つと、置く操作が出る。範囲の中で手から離した Holdable も載る。持ち上げると外れる。
// 参加者は、見た目の solid() の床に立つと、Carrier がなくても一緒に動く。
const SLACK = 0.05; // 床の高さのずれの許容（m）

export class Carrier extends Component {
  static actions = {
    place: { label: 'object.putDown', when: (part, player) => Boolean(part.#heldBy(player)) }
  };

  constructor({ size, at = [0, 0, 0] } = {}) {
    super();
    if (!Array.isArray(size) || size.length !== 3 || !size.every((v) => v > 0 && Number.isFinite(v)))
      throw new Error('Carrier: size は [幅, 高さ, 奥行き] を正の数で指定してください');
    if (!Array.isArray(at) || at.length !== 3 || !at.every(Number.isFinite))
      throw new Error('Carrier: at は [x, y, z] の数で指定してください');
    Object.assign(this, { size, at });
  }

  #heldBy(player) {
    return this.world.components(Holdable).find((part) => part.state.heldBy === player.id && part.object !== this.object);
  }
  // 持っている物を、手に近い範囲の中へ置く
  place(player) {
    const held = this.#heldBy(player);
    if (!held) return this.refuse('object.notHeld');
    held.release();
    const { size, at, object } = this, [x, , z] = this.#local(held.object.position);
    const inside = (v, length) => Math.max(-length / 2, Math.min(length / 2, v)) * 0.8; // 縁からはみ出さない所
    const [right, back] = [at[0] + inside(x, size[0]), at[2] + inside(z, size[2])];
    const [sin, cos] = [Math.sin(object.yaw), Math.cos(object.yaw)];
    held.object.position = {
      x: object.position.x + cos * right + sin * back, y: object.position.y + at[1], z: object.position.z - sin * right + cos * back
    };
    held.object.attachTo(object);
  }

  // 範囲の床の中央から見た位置
  #local({ x, y, z }) {
    const { position, yaw } = this.object, { at } = this;
    const [dx, dz] = [x - position.x, z - position.z], [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    return [cos * dx - sin * dz - at[0], y - position.y - at[1], sin * dx + cos * dz - at[2]];
  }
  // 世界座標の点が、受け取る範囲の中にあるか
  contains(point) {
    const [x, up, z] = this.#local(point), { size } = this;
    return Math.abs(x) <= size[0] / 2 && Math.abs(z) <= size[2] / 2 && up >= -SLACK && up <= size[1];
  }

  // 運んでいる物
  get items() { return this.object.children; }

  // 運んでいる物を、その場に残して外す。外した物を返す
  unload() {
    const items = [...this.items];
    for (const item of items) item.attachTo(null);
    return items;
  }

  // object を、その位置を範囲に含む物に付ける。重なる場合は、範囲の小さいほう（車内の台車など）に付ける
  static load(object) {
    const within = (carrier) => {
      for (let at = carrier; at; at = at.parent) if (at === object) return true;
      return false;
    };
    const volume = ({ size: [w, h, d] }) => w * h * d;
    const [found] = object.world.components(Carrier)
      .filter((part) => (object.room === null || part.object.room === object.room) && !within(part.object) && part.contains(object.position))
      .sort((a, b) => volume(a) - volume(b));
    if (found) object.attachTo(found.object);
    return found?.object ?? null;
  }
}
