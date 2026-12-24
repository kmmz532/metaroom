// 物（EntityObject）と部品（Component）の基底クラス。描画・入力・通信に依存しない。
//
//   static state   : 最初の状態。共有・保存される。JSON にできる値だけを入れる。継承した分と合わせる
//   static actions : プレイヤーが実行できるメソッド。{ メソッド名: { label?, reach?, accepts?, when? } }
//     label  : 案内に出す動詞（言語ファイルのキーか文字列）。(part) => 文字列 でもよい
//     reach  : 操作の実行距離（m）。省略時は 1.6。距離制限なしは Infinity（案内の表示可否は entities.place の prompts で別に指定）
//     accepts: (value) => boolean。値を受け取る操作に必須
//     when   : (part, player) => boolean。案内を出す条件。実行の可否はメソッド内で判定する
//
// 任意のメソッド
//   tick(dt)          : 1刻みごとの処理
//   awake()           : tick が必要な間だけ true を返す。省略すると常に tick を呼ぶ
//   playerLeft(player): 参加者が離れたとき
//
// 状態・位置・速度を変えられるのは、これらのメソッドの中だけ。
const inherited = (type, key) => {
  const chain = [];
  for (let c = type; c && c !== Function.prototype; c = Object.getPrototypeOf(c))
    if (Object.hasOwn(c, key)) chain.unshift(c[key]);
  return Object.assign({}, ...chain);
};
export const initialStateOf = (part) => structuredClone(inherited(part.constructor, 'state'));
export const actionsOf = (part) => inherited(part.constructor, 'actions');

// 操作を断るときの戻り値。reason は言語ファイルのキーか、表示する文
export class Refusal {
  constructor(reason) { this.reason = reason; }
}

export class Component {
  #object = null;
  get object() { return this.#object; }
  get world() { return this.#object?.world; }
  get state() { return this.world.dataOf(this).state; }
  refuse(reason) { return new Refusal(reason); }
  // 物に取り付ける。EntityWorld が呼ぶ
  attach(object) {
    if (this.#object && this.#object !== object)
      throw new Error(`${this.constructor.name} はすでに別の物に付いています`);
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

  // 世界座標
  get position() { return this.#world.dataOf(this).position; }
  set position({ x, y, z }) { this.#world.writableDataOf(this).position = { x, y, z }; }
  get velocity() { return this.#world.dataOf(this).velocity; }
  set velocity({ x, y, z }) { this.#world.writableDataOf(this).velocity = { x, y, z }; }
  get yaw() { return this.#world.dataOf(this).yaw; }
  set yaw(value) { this.#world.writableDataOf(this).yaw = value; }

  // 参加者の体の点（player.point(名前)）に付いて動く。null で解除する。
  // offset は参加者の向きを基準にしたずれ { right?, up?, forward? }（m）
  get following() { return this.#world.dataOf(this).following; }
  follow(target, { right = 0, up = 0, forward = 0 } = {}) {
    this.#world.writableDataOf(this).following = target
      ? { player: target.player, point: target.point, right, up, forward } : null;
  }

  component(type) { return this.components.find((part) => part instanceof type); }
  refuse(reason) { return new Refusal(reason); }
  // World に置く・外す。EntityWorld が呼ぶ
  attach(world, id) {
    if (world && this.#world) throw new Error(`${this.constructor.name} はすでに置かれています`);
    this.#world = world;
    this.#id = world ? id : null;
  }
}
