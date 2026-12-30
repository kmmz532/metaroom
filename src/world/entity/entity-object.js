import { normalizeColliderSpec } from '../../physics/collision.js';
import { pointOf } from '../point.js';
import { WorldObject } from '../world-object.js';

// 状態と操作を参加者で共有する物（EntityObject）と部品（Component）の基底クラス。
// 階層は確定: WorldObject > EntityObject > AvatarEntity。描画・入力・通信に依存しない。
// 個体として状態・位置を管理する物。分類軸は原則固定かどうかで、共有するかどうかではない。
// 家具移動プラグインなどで座標が動く・共有されるようになった StaticObject は、こちらへ昇格しうる。
//
//   static state   : 最初の状態。共有・保存される。JSON にできる値だけを入れる。継承した分と合わせる。
//                    項目は後から追加してよい。古い保存データに無い項目は、ここに書いた値になる
//   static secret  : Host だけが持つ状態の最初の値。ほかの参加者へ送らない。操作・tick・playerLeft・reveal の中でだけ
//                    this.secret で読める。触れた操作は Host の結果を待つ（それ以外の操作は先に動かす）
//   static collider: 当たり判定の設計。'soft'（柔らかい）・'hard'（硬い）・'none'（なし、既定）か
//     { mode, radius, height, softness, top, size }。状態で変わる物は、状態から決める関数にする:
//     static collider = (door) => (door.state.open ? 'none' : 'hard')
//     置く側の指定（entities.place / define の collider）で個体ごとに上書きできる。
//     StaticObject は硬い判定が原則、AvatarEntity は柔らかい判定が既定（部屋・個体で切れる）
//   static actions : プレイヤーが実行できるメソッド。{ メソッド名: { label?, reach?, accepts?, when? } }
//     label  : 案内に出す動詞（言語ファイルのキーか文字列）。(part) => 文字列 でもよい
//     reach  : 操作の実行距離（m）。省略時は 1.6。距離制限なしは Infinity。entities.place の reach で、物ごとに上書きできる（案内の表示可否は entities.place の prompts で別に指定）
//     accepts: (value) => boolean。値を受け取る操作に必須
//     when   : (part, player) => boolean。案内を出す条件。実行の可否はメソッド内で判定する
//
// 任意のメソッド
//   tick(dt)          : 1刻みごとの処理
//   awake()           : tick が必要な間だけ true を返す。省略すると常に tick を呼ぶ
//   playerLeft(player): 参加者が離れたとき
//   restored()        : 保存から復元した直後。保存した値より今の定義を優先するものを、ここで当て直す。Host だけで呼ばれる
//   reveal(player)    : その参加者だけに見せる内容を返す。本人の画面で this.revealed になる。この物の state と secret だけから決める
//
// 状態・位置・速度を変えられるのは、これらのメソッドの中だけ。
// 物を増やす・減らすのも同じで、this.world.spawn(種類, …)・remove(物)・clone(物, …) を使う。
// 傾き [x, y, z]（ラジアン）
export const isTurn = (value) => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
const inherited = (type, key) => {
  const chain = [];
  for (let c = type; c && c !== Function.prototype; c = Object.getPrototypeOf(c))
    if (Object.hasOwn(c, key)) chain.unshift(c[key]);
  return Object.assign({}, ...chain);
};
export const initialStateOf = (part) => structuredClone(inherited(part.constructor, 'state'));
export const initialSecretOf = (part) => structuredClone(inherited(part.constructor, 'secret'));
export const actionsOf = (part) => inherited(part.constructor, 'actions');

// 物 → 置かれている EntityWorld。物と部品からは this.world（規則用の窓口）だけを見せる
const homes = new WeakMap();
const homeOf = (object) => {
  const home = homes.get(object);
  if (!home) throw new Error(`${object.constructor.name} は置かれていないか、取り除かれています`);
  return home;
};

// 見た目のコンストラクタなど、置く前にも最初の状態を読めるようにする。変更はできない
const drafts = new WeakMap(); // 物・部品 → 最初の状態。一度置いた物は null
const frozen = (value) => {
  if (value && typeof value === 'object') Object.values(value).forEach(frozen);
  return Object.freeze(value);
};
function stateOf(part, owner) {
  const home = homes.get(owner);
  if (home) return home.dataOf(part).state;
  if (drafts.get(owner) === null) return homeOf(owner); // 取り除いた物はエラーにする
  if (!drafts.has(part)) drafts.set(part, frozen(initialStateOf(part)));
  return drafts.get(part);
}

function designOf(value, part, label, defaults) {
  if (typeof value !== 'function') return normalizeColliderSpec(value, label, defaults);
  const spec = value(part);
  if (spec === undefined) throw new Error(`${label}: 関数が当たり判定を返していません（無しにする場合は 'none' を返す）`);
  return normalizeColliderSpec(spec, label, defaults);
}
// 当たり判定の宣言。近い宣言が勝つ。宣言が無ければ 'none'
export function colliderSpecOf(part, override) {
  let declared;
  for (let c = part.constructor; c && c !== Function.prototype; c = Object.getPrototypeOf(c))
    if (Object.hasOwn(c, 'collider')) { declared = c.collider; break; }
  const base = designOf(declared, part, `${part.constructor.name}.collider`, { mode: 'none' });
  return override === undefined ? base
    : designOf(override, part, `${part.constructor.name} collider`, base);
}

// 本体の名前を隠すと、状態や保存が黙って壊れる。置くときに知らせる
const HOOKS = ['tick', 'awake', 'playerLeft', 'restored', 'reveal'];
const LIFECYCLE = ['constructor', 'attach', 'detach', 'activate', 'deactivate', 'dispose'];
const namesOf = new Map();
// 基底クラスが使う名前。{ own: インスタンスの欄, all: 操作の名前に使えないもの }
function baseNames(Base) {
  if (!namesOf.has(Base)) {
    const own = new Set(Object.getOwnPropertyNames(new Base())), all = new Set([...own, ...HOOKS]);
    for (let p = Base.prototype; p; p = Object.getPrototypeOf(p))
      for (const name of Object.getOwnPropertyNames(p)) all.add(name);
    namesOf.set(Base, { own, all });
  }
  return namesOf.get(Base);
}
const baseOf = (part) => (part instanceof Component ? Component : EntityObject);
export const isReservedAction = (part, name) => baseNames(baseOf(part)).all.has(name);
export function checkNames(id, part) {
  const Base = baseOf(part), { own, all } = baseNames(Base), type = part.constructor.name;
  const taken = (name) => all.has(name) && !HOOKS.includes(name) && !LIFECYCLE.includes(name);
  for (const name of Object.getOwnPropertyNames(part))
    if (taken(name) && !own.has(name))
      throw new Error(`${id}: ${type} の ${name} は本体が使う名前です${
        name === 'state' || name === 'secret' ? `。最初の値は static ${name} = { … } と書いてください` : '。別の名前にしてください'}`);
  for (let p = Object.getPrototypeOf(part); p && p !== Base.prototype; p = Object.getPrototypeOf(p))
    for (const name of Object.getOwnPropertyNames(p))
      if (taken(name)) throw new Error(`${id}: ${type} の ${name} は本体が使う名前です。別の名前にしてください`);
}

// 操作を断るときの戻り値。reason は言語ファイルのキーか、表示する文
export class Refusal {
  constructor(reason) { this.reason = reason; }
}

export class Component {
  #object = null;
  get object() { return this.#object; }
  get world() { return this.#object?.world ?? null; }
  get state() { return stateOf(this, this.#object ?? this); }
  get secret() { return this.#home.secretOf(this); }
  get revealed() { return this.#home.revealedOf(this); }
  get #home() { return homeOf(this.#object ?? this); }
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
  // 物に付ける部品。名前を付けて並べる: components = { 名前: new 部品() }
  // 状態は名前で保存されるため、名前を変えると、その部品の保存した状態は引き継がれない
  components = {};

  constructor() {
    super(null, undefined);
  }
  // 規則の中で使う窓口（RuleWorld）。置かれていない間は null
  get world() { return homes.get(this)?.rules ?? null; }
  // Entityの所属Roomは共有・保存されるWorldデータが正本。
  // roomの変更は操作ルール内で行い、Host確定後に全員へ反映する。
  get room() { return homes.get(this)?.roomOf(this) ?? null; }
  set room(value) { this.#home.setRoom(this, value); }
  // 基底の setRoom は配置前に自分の欄へ書くため、ここで置き換えないと指定が黙って失われる
  setRoom(room) {
    this.room = room;
    return this;
  }

  get #home() { return homeOf(this); }
  get state() { return stateOf(this, this); }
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
  // この物か、この物に付いた物の上に立つ・座る参加者（player の配列）
  get riders() { return this.#home.ridersOf(this); }

  // 参加者の体の点（player.point(名前)）に付いて動く。null で解除する。
  // offset は参加者の向きを基準にしたずれ { right?, up?, forward? }（m）
  get following() { return this.#home.dataOf(this).following; }
  // 右手に付けた物は、腕を前へ出して持つ姿勢になる。arm: false で姿勢を変えない
  // turn は付いている間の傾き [x, y, z]（ラジアン）。参加者の向きに対して傾ける
  follow(target, { right = 0, up = 0, forward = 0, arm = true, turn } = {}) {
    if (turn !== undefined && !isTurn(turn)) throw new TypeError('follow: turn は [x, y, z] の角度（ラジアン）で指定してください');
    if (target) this.attachTo(null);
    this.#home.writableDataOf(this).following = target
      ? { player: target.player, point: target.point, right, up, forward, ...(arm ? {} : { arm: false }), ...(turn && { turn: [...turn] }) } : null;
  }

  // 当たり判定の設計（宣言＋置く側の上書き）。mode は 'soft'・'hard'・'none'
  get colliderSpec() { return colliderSpecOf(this, homes.get(this)?.colliderOf(this)); }
  get colliderMode() { return this.colliderSpec.mode; }

  // この種類の部品。同じ種類を2つ以上付けた物では、this.components.名前 を使う
  component(type) { return Object.values(this.components).find((part) => part instanceof type); }
  refuse(reason) { return new Refusal(reason); }
  // World に置く・外す。EntityWorld が呼ぶ
  attach(world, id) {
    if (!world) {
      homes.delete(this);
      this.deactivate();
      // disposed 個体は再利用できないため、診断用に最後のIDを残す。
      if (this.phase === 'placing') this.id = null;
      return;
    }
    if (homes.has(this)) throw new Error(`${this.constructor.name} はすでに置かれています`);
    if (this.phase !== 'placing')
      throw new Error(`Cannot attach object ${this.id} in phase ${this.phase}`);
    homes.set(this, world);
    drafts.set(this, null);
    this.id = id;
    try {
      this.activate();
    } catch (error) {
      homes.delete(this);
      this.id = null;
      throw error;
    }
  }
}
