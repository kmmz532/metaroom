import { EntityObject } from '../../world/entity/entity-object.js';
import { Holdable } from '../objects/holdable.js';
import { Rolling } from '../objects/rolling.js';

const KICK_REACH = 14; // AIの仲間が蹴る位置まで含める
const within = (value, limit) => Number.isFinite(value) && Math.abs(value) <= limit;

// 持つ・投げる・蹴る・置き場へ返すことができるボール。storage は置き場の球の中心
export class Ball extends EntityObject {
  static actions = {
    kick: {
      reach: KICK_REACH,
      accepts: (v) => within(v?.yaw, 100) && within(v.speed, 12) && within(v.lift, 6) && Object.keys(v).length === 3
    },
    putBack: { label: '返す' }
  };

  constructor({ storage, radius, bounce, friction, colliders, bounds }) {
    super();
    this.storage = storage;
    this.radius = radius;
    this.components = {
      holdable: new Holdable({ throwSpeed: 6, arm: false, offset: { forward: radius * 0.75, up: radius * 0.65 } }),
      rolling: new Rolling({ radius, bounce, friction, colliders, bounds })
    };
  }

  get heldBy() { return this.component(Holdable).state.heldBy; }
  get stored() {
    const { position: p, storage: s } = this;
    return this.component(Rolling).state.resting && Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) < 1e-6;
  }

  kick(_player, { yaw, speed, lift }) {
    if (this.heldBy) return this.refuse('object.held');
    this.velocity = { x: Math.sin(yaw) * speed, y: lift, z: Math.cos(yaw) * speed };
  }
  putBack(player) {
    if (this.heldBy !== player.id) return this.refuse('object.notHeld');
    this.component(Holdable).release();
    this.position = this.storage;
    this.velocity = { x: 0, y: 0, z: 0 };
    this.component(Rolling).state.resting = true;
  }
}
