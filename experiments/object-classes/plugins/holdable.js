import { Component } from '../core/entity.js';

// 持つ・置く・投げる。持つ点（rightHand）は姿勢を送る側が決める
export class Holdable extends Component {
  static state = { heldBy: null };
  static actions = {
    pickUp: { label: '持つ', when: (part) => part.state.heldBy === null },
    putDown: { label: '置く', when: (part, player) => part.state.heldBy === player.id },
    throw: { label: '投げる', when: (part, player) => part.state.heldBy === player.id }
  };

  constructor({ throwSpeed = 6, throwLift = 3 } = {}) {
    super();
    this.throwSpeed = throwSpeed;
    this.throwLift = throwLift;
  }

  pickUp(player) {
    if (this.state.heldBy) return this.refuse('already-held');
    this.state.heldBy = player.id;
    this.object.velocity = { x: 0, y: 0, z: 0 };
    this.object.follow(player.point('rightHand'));
  }
  putDown(player) {
    if (this.state.heldBy !== player.id) return this.refuse('not-holding');
    this.release();
  }
  throw(player) {
    if (this.state.heldBy !== player.id) return this.refuse('not-holding');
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
