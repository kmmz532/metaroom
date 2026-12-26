import { normalizeColliderSpec } from '../../physics/collision.js';
import { pointOf } from '../point.js';
import { WorldObject } from '../world-object.js';

// 状態と操作を参加者で共有する物（EntityObject）と部品（Component）の基底クラス。
// 階層は確定: WorldObject > EntityObject > AvatarEntity。描画・入力・通信に依存しない。
// 個体として状態・位置を管理する物。分類軸は原則固定かどうかで、共有するかどうかではない。
// 家具移動プラグインなどで座標が動く・共有されるようになった StaticObject は、こちらへ昇格しうる。
//
//   static state   : 最初の状態。共有・保存される。JSON にできる値だけを入れる。継承した分と合わせる
//   static secret  : Host だけが持つ状態の最初の値。ほかの参加者へ送らない。操作・tick・playerLeft・reveal の中でだけ
//                    this.secret で読める。触れた操作は Host の結果を待つ（それ以外の操作は先に動かす）
//   static collider: 当たり判定の設計。'soft'（柔らかい）・'hard'（硬い）・'none'（なし、既定）か
//     { mode, radius, height, softness, top, size }。物ごとに決める。置く側の指定
//     （entities.place / define の collider）や setCollider() で個体ごとに上書きできる。
//     StaticObject は硬い判定が原則、AvatarEntity は柔らかい判定が既定（部屋・個体で切れる）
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
//   reveal(player)    : その参加者だけに見せる内容を返す。本人の画面で this.revealed になる。この物の state と secret だけから決める
//
// 状態・位置・速度を変えられるのは、これらのメソッドの中だけ。
// 物を増やす・減らすのも同じで、this.world.spawn(種類, …)・remove(物)・clone(物, …) を使う。
const inherited = (type, key) => {
  const chain = [];
  for (let c = type; c && c !== Function.prototype; c = Object.getPrototypeOf(c))
    if (Object.hasOwn(c, key)) chain.unshift(c[key]);
  return Object.assign({}, ...chain);
};
export const initialStateOf = (part) => structuredClone(inherited(part.constructor, 'state'));
export const initialSecretOf = (part) => structuredClone(inherited(part.constructor, 'secret'));
export const actionsOf = (part) => inherited(part.constructor, 'actions');

// 当たり判定の宣言。継承した分と合わせ、近い宣言が勝つ。宣言が無ければ 'none'
export function colliderSpecOf(part, override) {
  let declared;
  for (let c = part.constructor; c && c !== Function.prototype; c = Object.getPrototypeOf(c))
    if (Object.hasOwn(c, 'collider')) { declared = c.collider; break; }
  const base = normalizeColliderSpec(declared, `${part.constructor.name}.collider`, { mode: 'none' });
  return override === undefined ? base
    : normalizeColliderSpec(override, `${part.constructor.name} collider`, base);
}

// 操作を断るときの戻り値。reason は言語ファイルのキーか、表示する文
export class Refusal {
  constructor(reason) { this.reason = reason; }
}

export class Component {
  #object = null;
  get object() { return this.#object; }
  get world() { return this.#object?.world; }
  get state() { return this.world.dataOf(this).state; }
  get secret() { return this.world.secretOf(this); }
  get revealed() { return this.world.revealedOf(this); }
  refuse(reason) { return new Refusal(reason); }
  // 物に取り付ける。EntityWorld が呼ぶ
  attach(object) {
    if (this.#object && this.#object !== object)
      throw new Error(`${this.constructor.name} はすでに別の物に付いています`);
    this.#object = object;
  }
  // EntityWorld の登録処理が失敗した場合だけ、直前の関連付けを戻す。
  detach(object) {
    if (this.#object !== object) return false;
    this.#object = null;
    return true;
  }
}

export class EntityObject extends WorldObject {
  // 物に付ける部品。class ではなく、作った部品を並べる: components = [new 部品()]
  components = [];
  #world = null;
  #colliderOverride = undefined;

  constructor() {
    super(null, undefined);
  }
  get world() { return this.#world; }
  // Entityの所属Roomは共有・保存されるWorldデータが正本。
  // roomの変更は操作ルール内で行い、Host確定後に全員へ反映する。
  get room() { return this.#world ? this.#world.roomOf(this) : null; }
  set room(value) { this.#home.setRoom(this, value); }
  // 基底の setRoom は配置前に自分の欄へ書くため、ここで置き換えないと指定が黙って失われる
  setRoom(room) {
    this.room = room;
    return this;
  }

  get #home() {
    if (!this.#world) throw new Error(`${this.constructor.name} は置かれていないか、取り除かれています`);
    return this.#world;
  }
  get state() { return this.#home.dataOf(this).state; }
  get secret() { return this.#home.secretOf(this); }
  // reveal() が自分に見せた内容。届くまでは null
  get revealed() { return this.#home.revealedOf(this); }

  // 世界座標。ほかの物に付いている間も同じ
  get position() { return this.#home.dataOf(this).position; }
  set position(value) { this.#home.setPose(this, { position: pointOf(value) }); }
  get velocity() { return this.#home.dataOf(this).velocity; }
  set velocity(value) { this.#home.writableDataOf(this).velocity = pointOf(value, { name: 'velocity' }); }
  get yaw() { return this.#home.dataOf(this).yaw; }
  set yaw(value) { this.#home.setPose(this, { yaw: value }); }

  // ほかの物に付け、その物と一緒に動くまとまりにする。null で外す。付け外しで見た目の位置は変わらない
  attachTo(parent) { this.#home.setParent(this, parent); }
  get parent() { return this.#home.parentOf(this); }
  get children() { return this.#home.childrenOf(this); }

  // 参加者の体の点（player.point(名前)）に付いて動く。null で解除する。
  // offset は参加者の向きを基準にしたずれ { right?, up?, forward? }（m）
  get following() { return this.#home.dataOf(this).following; }
  follow(target, { right = 0, up = 0, forward = 0 } = {}) {
    if (target) this.attachTo(null);
    this.#home.writableDataOf(this).following = target
      ? { player: target.player, point: target.point, right, up, forward } : null;
  }

  // 当たり判定の設計（宣言＋個体の上書き）。mode は 'soft'・'hard'・'none'
  get colliderSpec() { return colliderSpecOf(this, this.#colliderOverride); }
  get colliderMode() { return this.colliderSpec.mode; }
  // 個体ごとに当たり判定を変える。置く前でも後でもよい（登録側が毎回読む）
  setCollider(spec) {
    this.#colliderOverride = spec;
    colliderSpecOf(this, spec); // 不正な指定はここで理由付きエラー
    return this;
  }

  component(type) { return this.components.find((part) => part instanceof type); }
  refuse(reason) { return new Refusal(reason); }
  // World に置く・外す。EntityWorld が呼ぶ
  attach(world, id) {
    if (!world) {
      this.#world = null;
      this.deactivate();
      // disposed 個体は再利用できないため、診断用に最後のIDを残す。
      if (this.phase === 'placing') this.id = null;
      return;
    }
    if (this.#world) throw new Error(`${this.constructor.name} はすでに置かれています`);
    if (this.phase !== 'placing')
      throw new Error(`Cannot attach object ${this.id} in phase ${this.phase}`);
    this.#world = world;
    this.id = id;
    try {
      this.activate();
    } catch (error) {
      this.#world = null;
      this.id = null;
      throw error;
    }
  }
}
