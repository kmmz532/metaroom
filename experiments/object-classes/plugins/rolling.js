import { resolveSphere } from '../../../src/physics/collision.js';
import { Component } from '../core/entity.js';

const SUBSTEP = 1 / 90;

// 速度に従って転がる・弾む球。転がる物同士もぶつかる
export class Rolling extends Component {
  static state = { resting: false };

  constructor({ radius = 0.2, bounce = 0.6, friction = 2 } = {}) {
    super();
    Object.assign(this, { radius, bounce, friction });
  }

  tick(dt) {
    const { object, state } = this;
    if (object.following) { state.resting = false; return; }
    if (Math.hypot(object.velocity.x, object.velocity.y, object.velocity.z) > 0) state.resting = false;
    if (state.resting) return;
    for (let left = dt; left > 1e-9; left -= SUBSTEP) {
      const h = Math.min(left, SUBSTEP);
      object.velocity.y -= 9.81 * h;
      for (const axis of ['x', 'y', 'z']) object.position[axis] += object.velocity[axis] * h;
      this.touchWorld(h);
      this.touchOthers();
    }
  }

  touchWorld(h) {
    const { position, velocity } = this.object;
    for (const box of this.world.colliders) {
      const normal = resolveSphere(position, this.radius, box);
      if (!normal) continue;
      const into = velocity.x * normal.x + velocity.y * normal.y + velocity.z * normal.z;
      const onFloor = normal.y > 0.7;
      if (into < 0) {
        const push = -(onFloor && into > -0.6 ? 1 : 1 + this.bounce) * into;
        for (const axis of ['x', 'y', 'z']) velocity[axis] += normal[axis] * push;
      }
      if (!onFloor) continue;
      velocity.x *= Math.exp(-this.friction * h);
      velocity.z *= Math.exp(-this.friction * h);
      if (Math.hypot(velocity.x, velocity.y, velocity.z) < 0.05) {
        this.object.velocity = { x: 0, y: 0, z: 0 };
        this.state.resting = true;
        return;
      }
    }
  }

  touchOthers() {
    const a = this.object;
    for (const other of this.world.components(Rolling)) {
      const b = other.object;
      if (other === this || b.following) continue;
      const d = { x: a.position.x - b.position.x, y: a.position.y - b.position.y, z: a.position.z - b.position.z };
      const distance = Math.hypot(d.x, d.y, d.z);
      const overlap = this.radius + other.radius - distance;
      if (overlap <= 0 || distance < 1e-6) continue;
      const speed = ['x', 'y', 'z'].reduce((sum, k) => sum + (a.velocity[k] - b.velocity[k]) * d[k] / distance, 0);
      for (const k of ['x', 'y', 'z']) {
        const n = d[k] / distance;
        a.position[k] += n * overlap / 2;
        b.position[k] -= n * overlap / 2;
        if (speed >= 0) continue;
        const push = -(1 + this.bounce) * speed / 2 * n;
        a.velocity[k] += push;
        b.velocity[k] -= push;
      }
      other.state.resting = false;
    }
  }
}
