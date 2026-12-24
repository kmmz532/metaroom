// 物と部品の基底クラス。描画・入力・通信には依存しない。
//
//   static state   : 最初の状態。共有・保存される。JSON にできる値だけを入れる
//   static actions : プレイヤーが実行できるメソッド。{ メソッド名: { label, accepts?, reach? } }
//     accepts(value): 値を受け取る操作に必須。受け付ける値なら true を返す
//     reach         : 実行できる距離（m）。省略時は 2.5
//
// 状態を変えられるのはルール（actions のメソッド、tick、playerLeft）の中だけ。
import { refuse } from './refusal.js';

const inherited = (type, key) => {
  const chain = [];
  for (let c = type; c && c !== Function.prototype; c = Object.getPrototypeOf(c))
    if (Object.hasOwn(c, key)) chain.unshift(c[key]);
  return Object.assign({}, ...chain);
};
export const initialStateOf = (part) => structuredClone(inherited(part.constructor, 'state'));
export const actionsOf = (part) => inherited(part.constructor, 'actions');

export class Component {
  #object = null;
  get object() { return this.#object; }
  get world() { return this.#object?.world; }
  get state() { return this.#object.world.dataOf(this).state; }
  refuse(code) { return refuse(code); }
  // 物に取り付ける。World が呼ぶ
  attach(object) {
    if (this.#object) throw new Error(`${this.constructor.name} はすでに別の物に付いています`);
    this.#object = object;
  }
}

export class EntityObject {
  components = [];
  #world = null;
  #id = null;

  get id() { return this.#id; }
  get world() { return this.#world; }
  get state() { return this.#world.dataOf(this).state; }

  get position() { return this.#world.dataOf(this).position; }
  set position({ x, y, z }) { this.#world.writableDataOf(this).position = { x, y, z }; }
  get velocity() { return this.#world.dataOf(this).velocity; }
  set velocity({ x, y, z }) { this.#world.writableDataOf(this).velocity = { x, y, z }; }
  get yaw() { return this.#world.dataOf(this).yaw; }
  set yaw(value) { this.#world.writableDataOf(this).yaw = value; }

  // 追従先は player.point(名前)。null で解除する
  get following() { return this.#world.dataOf(this).following; }
  follow(target) { this.#world.writableDataOf(this).following = target ? { ...target } : null; }

  component(type) { return this.components.find((part) => part instanceof type); }
  refuse(code) { return refuse(code); }
  // World に置く。World が呼ぶ
  place(world, id) {
    if (this.#world) throw new Error(`${this.constructor.name} はすでに置かれています`);
    this.#world = world;
    this.#id = id;
  }
}
