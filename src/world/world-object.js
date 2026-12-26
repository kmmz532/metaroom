// オブジェクト階層の基底。設計は確定で、例外を作らない。
//
//   WorldObject（基底：ID・Type ID・所属Room・座席・当たり判定・ライフサイクル）
//   ├── StaticObject（原則固定配置の物）
//   └── EntityObject（状態と操作を参加者で共有する物）
//       └── AvatarEntity（プレイヤー・NPC・遠隔参加者の身体）
//
// 分類軸は原則固定かどうかであり、共有するかどうかではない。StaticObject は原則固定配置の物で、例外的に表示内容などを共有しても分類は変わらない。座標が動く・共有される部分は Entity 的であり、家具移動プラグインなどで動かせる・座標を共有するようになった時点で StaticObject から EntityObject へ昇格しうる。EntityObject は個体として状態・位置を管理する物である。
import { createAttachment } from './attachment.js';
import { validId } from './world-data.js';

// 座席を動くオブジェクトに取り付ける。座席専用の仕組みではなく、
// 共通の追従（attachment.js）に座席のフィールド名を結び付けたもの。
// anchor / local / localYaw を宣言すると x / wz / seatY / faceYaw は
// 親の現在の姿勢から毎回計算され、座ったアバターが追従する。
export function attachSeat(seat) {
  if (!seat?.anchor && !seat?.parent) return seat;
  if (!seat.local)
    throw new Error('anchored seat needs anchor and finite local {x, y, z}');
  const attachment = createAttachment({
    parent: seat.parent ?? seat.anchor, local: seat.local, localYaw: seat.localYaw ?? 0
  });
  attachment.bind(seat, {
    x: 'x', wz: 'z', seatY: 'y', faceYaw: 'yaw',
    approachYaw: { from: 'yaw', offset: seat.localApproachYaw ?? 0 }
  });
  // 進行方向で向きを変える乗り物（トロッコ）が seat.localYaw を
  // 書き換えられるよう、attachment へ通す。
  Object.defineProperty(seat, 'localYaw', {
    enumerable: true, configurable: true,
    get: () => attachment.localYaw,
    set: (value) => { attachment.localYaw = value; }
  });
  return seat;
}

// Runtime identity of a single placed object. Not a persisted or network ID.
// The symbol travels with copied runtime records, but not with JSON data.
const OBJECT = Symbol('worldObject');

export class WorldObject {
  #phase = 'placing';
  #id = null;
  #room = null;

  constructor(id = null, typeId = null) {
    this.#id = id;
    this.typeId = typeId ?? this.constructor.name;
    // 座席と当たり判定はObjectが持つ。部屋は集めて管理する側。
    this.seats = [];
    this.colliders = [];
  }

  get id() { return this.#id; }
  set id(value) {
    if (this.#phase !== 'placing' && value !== this.#id)
      throw new Error(`Cannot change the id of a ${this.#phase} WorldObject (id: ${this.#id})`);
    this.#id = value;
  }

  get room() { return this.#room; }
  // StaticObject等の配置時に所属Roomを確定する。activeになった後は変更しない。
  setRoom(room) {
    if (this.#phase !== 'placing')
      throw new Error(`Cannot change the room of a ${this.#phase} WorldObject (id: ${this.id})`);
    if (room !== null && !validId(room))
      throw new TypeError('WorldObject.room must be null or a non-empty Room id');
    this.#room = room;
    return this;
  }

  addSeat(seat) {
    attachSeat(seat);
    if (!seat || ![seat.x, seat.wz, seat.seatY].every(Number.isFinite))
      throw new Error(`seat needs finite x, wz, seatY (object ${this.id})`);
    seat.floorY ??= 0;
    this.seats.push(seat);
    return seat;
  }
  addCollider(collider) {
    if (!collider || typeof collider !== 'object')
      throw new Error(`collider must be an object (object ${this.id})`);
    this.colliders.push(collider);
    return collider;
  }

  get phase() { return this.#phase; }
  get active() { return this.#phase === 'active'; }
  get disposed() { return this.#phase === 'disposed'; }
  // 部屋に入っているか。枝ごとに「入る」経路が違うので、各枝が上書きする
  get added() { return this.active; }

  activate() {
    if (this.#phase !== 'placing') throw new Error(`Cannot activate object ${this.id} in phase ${this.#phase}`);
    this.#phase = 'active';
  }

  // 部屋から外して、また入れられる状態に戻す（破棄ではない）
  deactivate() {
    if (this.#phase === 'active') this.#phase = 'placing';
  }

  dispose() {
    if (this.disposed) return false;
    this.#phase = 'disposed';
    return true;
  }

  // Connect a runtime resource (e.g. a collider, seat, or presentation root)
  // to its instance without making the instance own renderer resources.
  bind(resource) {
    if (this.disposed) throw new Error(`Object ${this.id} is disposed`);
    const current = WorldObject.of(resource);
    if (current === this) return resource;
    if (current) throw new Error('Resource already belongs to a different world object');
    Object.defineProperty(resource, OBJECT, { value: this, enumerable: true });
    return resource;
  }

  static of(resource) {
    return resource?.[OBJECT];
  }
}

// 原則固定配置の物。壁・床・家具・看板・明かり、スクリーン／ホログラムの
// 表示面がここ。例外的に表示内容などを共有しても分類は変わらない
// （ホログラムは表示面であり、内容の共有で再分類しない。座標が動く・
// 共有されるようになれば、その部分は Entity 的で昇格の対象になる）。
//
// 制作者APIのクラス（BoxObject 等）はこの枝で、「作る」と「部屋に入れる」
// を分ける。作っただけでは表示も当たり判定も座席も操作も無く、
// app.objects.add() / context.objects.add() で有効になり、remove() で
// 外れてまた add でき、dispose() で外して素材も破棄する。
// 部屋定義で置く物（createObjects）は id・typeId を渡して作る。
export class StaticObject extends WorldObject {
  constructor(builtOrId = null, labelOrTypeId = null) {
    const built = builtOrId && typeof builtOrId === 'object' && builtOrId.object ? builtOrId : null;
    super(built ? null : builtOrId, labelOrTypeId ?? undefined);
    this._built = built;
    this._object = built?.object ?? null;
    this._label = labelOrTypeId ?? this.constructor.name;
    this._env = null;
    this._handles = null;
    if (built) {
      // 関数形の戻り値（メッシュ）から dispose() しても状態がずれないようにする
      this._object.dispose = () => this.dispose();
      if (built.legacyHost) built.attachLegacy(this, built.legacyHost, this._label);
    }
  }

  // THREE 側の実体。細かい見た目を触る場合の逃げ道。
  get object() { return this._object; }
  get position() { return this._object?.position; }
  get name() { return this._object?.name; }
  set name(value) { if (this._object) this._object.name = String(value); }
  get visible() { return this._object?.visible; }
  set visible(value) { if (this._object) this._object.visible = Boolean(value); }
  get added() { return this._env !== null || this.active; }

  _attach(env) {
    if (!this._built)
      throw new Error(`${this._label}: 部屋定義で置く物は objects.add() では追加できません`);
    if (this.disposed)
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
    if (this.disposed) return false;
    this.remove();
    this._built?.disposeResources();
    return super.dispose();
  }
}
