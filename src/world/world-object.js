import * as THREE from 'three';

// 座席を動くオブジェクトに取り付ける。seat.anchor（Object3D）と
// seat.local（anchorローカル座標の座面位置）・seat.localYaw を宣言すると、
// x / wz / seatY / faceYaw はanchorの現在のワールド変換から毎回計算される。
// 乗り物のように親が動いても、座席のワールド位置が古くならない。
// 座った側（sitting）はこの現在値を毎フレーム読み直して追従する。
export function attachSeat(seat) {
  if (!seat?.anchor) return seat;
  const { anchor } = seat;
  if (typeof anchor.localToWorld !== 'function' || !seat.local ||
      ![seat.local.x, seat.local.y, seat.local.z].every(Number.isFinite))
    throw new Error('anchored seat needs anchor Object3D and finite local {x, y, z}');
  const world = () => {
    anchor.updateWorldMatrix(true, false);
    return anchor.localToWorld(new THREE.Vector3(seat.local.x, seat.local.y, seat.local.z));
  };
  const yaw = () => {
    anchor.updateWorldMatrix(true, false);
    const q = anchor.getWorldQuaternion(new THREE.Quaternion());
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    return Math.atan2(fwd.x, fwd.z) + (seat.localYaw ?? 0);
  };
  Object.defineProperties(seat, {
    x: { enumerable: true, get: () => world().x },
    wz: { enumerable: true, get: () => world().z },
    seatY: { enumerable: true, get: () => world().y },
    faceYaw: { enumerable: true, get: yaw },
    approachYaw: { enumerable: true, get: () => yaw() + (seat.localApproachYaw ?? 0) }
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
