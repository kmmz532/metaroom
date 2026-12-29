import { Component } from '../../world/entity/entity-object.js';

// 上や中に置いた物を、一緒に運ぶ。電車・昇降機・台車・盆など、動く物に付ける
//   size: 物を受け取る範囲の [幅, 高さ, 奥行き]（m）
//   at  : 範囲の床の中央の [x, y, z]。運ぶ物の位置と向きを基準にする
// Holdable を範囲の中で手から離すと、運ぶ物に付く（attachTo）。持ち上げると外れる。
// 参加者は運ばない。
const SLACK = 0.05; // 床の高さのずれの許容（m）

export class Carrier extends Component {
  constructor({ size, at = [0, 0, 0] } = {}) {
    super();
    if (!Array.isArray(size) || size.length !== 3 || !size.every((v) => v > 0 && Number.isFinite(v)))
      throw new Error('Carrier: size は [幅, 高さ, 奥行き] を正の数で指定してください');
    if (!Array.isArray(at) || at.length !== 3 || !at.every(Number.isFinite))
      throw new Error('Carrier: at は [x, y, z] の数で指定してください');
    Object.assign(this, { size, at });
  }

  // 世界座標の点が、受け取る範囲の中にあるか
  contains({ x, y, z }) {
    const { position, yaw } = this.object, { size, at } = this;
    const [dx, dz] = [x - position.x, z - position.z], [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const up = y - position.y - at[1];
    return Math.abs(cos * dx - sin * dz - at[0]) <= size[0] / 2 && Math.abs(sin * dx + cos * dz - at[2]) <= size[2] / 2 &&
      up >= -SLACK && up <= size[1];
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
      .filter((part) => part.object.room === object.room && !within(part.object) && part.contains(object.position))
      .sort((a, b) => volume(a) - volume(b));
    if (found) object.attachTo(found.object);
    return found?.object ?? null;
  }
}
