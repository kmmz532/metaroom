import { Component } from '../../world/entity/entity-object.js';

// 手に持つ・置く・投げる。offset は手からのずれ { right?, up?, forward? }（m）
export class Holdable extends Component {
  static state = { heldBy: null };
  static actions = {
    pickUp: { label: 'object.pickUp', when: (part) => part.state.heldBy === null },
    putDown: { label: 'object.putDown', when: (part, player) => part.state.heldBy === player.id },
    throw: { label: 'object.throw', when: (part, player) => part.throwSpeed > 0 && part.state.heldBy === player.id }
  };

  constructor({ throwSpeed = 0, throwLift = 3.8, offset } = {}) {
    super();
    Object.assign(this, { throwSpeed, throwLift, offset });
  }

  pickUp(player) {
    if (this.state.heldBy) return this.refuse('object.held');
    this.state.heldBy = player.id;
    this.object.velocity = { x: 0, y: 0, z: 0 };
    this.object.follow(player.point('rightHand'), this.offset);
  }
  putDown(player) {
    if (this.state.heldBy !== player.id) return this.refuse('object.notHeld');
    this.release();
  }
  throw(player) {
    if (this.state.heldBy !== player.id) return this.refuse('object.notHeld');
    this.release();
    const { x, z } = player.forward;
    this.object.velocity = { x: x * this.throwSpeed, y: this.throwLift, z: z * this.throwSpeed };
  }
  playerLeft(player) {
    if (this.state.heldBy === player.id) this.release();
  }
  release() {
    this.state.heldBy = null;
    this.object.follow(null);
  }
}
