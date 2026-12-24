import { resolveSphere } from '../../physics/collision.js';
import { Component } from '../../world/entity/entity-object.js';

const SUBSTEP = 1 / 90;
const AXES = ['x', 'y', 'z'];

// 弾んで転がる球。転がる物同士もぶつかる。
//   colliders(): ぶつかる形の配列（physics/collision.js）
//   bounds     : 出られない範囲 { minX, maxX, minZ, maxZ }。省略すると床（y = 0）だけ
//   bounces は強く弾んだ回数、impact は最後の速さ。音などの表示は、回数の変化を見て出す
export class Rolling extends Component {
  static state = { resting: true, bounces: 0, impact: 0 };

  constructor({ radius = 0.2, bounce = 0.6, friction = 2, colliders = () => [], bounds = null } = {}) {
    super();
    Object.assign(this, { radius, bounce, friction, colliders, bounds });
  }

  awake() {
    const { following, velocity } = this.object;
    return following !== null || !this.state.resting || Math.hypot(velocity.x, velocity.y, velocity.z) > 0;
  }

  tick(dt) {
    this.state.resting = false;
    if (this.object.following) return this.keepInside();
    for (let left = dt; left > 1e-9 && !this.state.resting; left -= SUBSTEP) this.move(Math.min(left, SUBSTEP));
  }

  move(h) {
    const { position, velocity } = this.object;
    velocity.y -= 9.81 * h;
    for (const axis of AXES) position[axis] += velocity[axis] * h;
    this.landed = false;
    for (const box of this.colliders()) {
      const normal = resolveSphere(position, this.radius, box);
      if (normal) this.hit(normal, h);
    }
    for (const normal of this.keepInside()) this.hit(normal, h);
    this.touchOthers();
    if (this.landed && Math.hypot(velocity.x, velocity.y, velocity.z) < 0.05) {
      this.object.velocity = { x: 0, y: 0, z: 0 };
      this.state.resting = true;
    }
  }

  // 範囲と床の内側へ戻し、触れた面の向きを返す
  keepInside() {
    const { bounds, radius } = this;
    const p = this.object.position;
    const touched = [];
    const keep = (axis, limit, side) => {
      if ((p[axis] - limit) * side >= 0) return;
      p[axis] = limit;
      touched.push({ x: 0, y: 0, z: 0, [axis]: side });
    };
    if (bounds) {
      keep('x', bounds.minX + radius, 1);
      keep('x', bounds.maxX - radius, -1);
      keep('z', bounds.minZ + radius, 1);
      keep('z', bounds.maxZ - radius, -1);
    }
    keep('y', radius, 1);
    return touched;
  }

  // 面で跳ね返す。弱い着地は弾ませずに落ち着かせる
  hit(normal, h) {
    const { velocity } = this.object;
    const into = velocity.x * normal.x + velocity.y * normal.y + velocity.z * normal.z;
    const floor = normal.y > 0.7;
    if (into < 0) {
      const push = -(floor && into > -0.6 ? 1 : 1 + this.bounce) * into;
      for (const axis of AXES) velocity[axis] += normal[axis] * push;
      if (into < -1.2) {
        this.state.bounces++;
        this.state.impact = -into;
      }
    }
    if (!floor) return;
    this.landed = true;
    velocity.x *= Math.exp(-this.friction * h);
    velocity.z *= Math.exp(-this.friction * h);
  }

  touchOthers() {
    const a = this.object;
    for (const other of this.world.components(Rolling)) {
      if (other === this || other.object.following) continue;
      const b = other.object;
      const d = { x: a.position.x - b.position.x, y: a.position.y - b.position.y, z: a.position.z - b.position.z };
      const distance = Math.hypot(d.x, d.y, d.z);
      const overlap = this.radius + other.radius - distance;
      if (overlap <= 0 || distance < 1e-5) continue;
      const speed = AXES.reduce((sum, k) => sum + (a.velocity[k] - b.velocity[k]) * d[k] / distance, 0);
      for (const k of AXES) {
        const n = d[k] / distance;
        a.position[k] += n * overlap / 2;
        b.position[k] -= n * overlap / 2;
        if (speed >= 0) continue;
        const push = -(1 + this.bounce) * speed / 2 * n;
        a.velocity[k] += push;
        b.velocity[k] -= push;
      }
      other.state.resting = false;
      other.keepInside();
    }
    this.keepInside();
  }
}
