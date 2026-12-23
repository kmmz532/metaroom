import { createAttachment } from './attachment.js';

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

  constructor(id, typeId) {
    this.id = id;
    this.typeId = typeId;
    // 座席と当たり判定はObjectが持つ。部屋は集めて管理する側。
    this.seats = [];
    this.colliders = [];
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

  get active() { return this.#phase === 'active'; }
  get disposed() { return this.#phase === 'disposed'; }

  activate() {
    if (this.#phase !== 'placing') throw new Error(`Cannot activate object ${this.id} in phase ${this.#phase}`);
    this.#phase = 'active';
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

// 継承階層: 物の種類と共通責務を表す。
export class StaticObject extends WorldObject {}
export class Entity extends WorldObject {
  constructor(id, typeId) {
    super(id, typeId);
    Object.defineProperty(this, 'state', { value: null, writable: true, enumerable: true });
  }
}
export class EntityObject extends Entity {}
export class AvatarEntity extends Entity {}
