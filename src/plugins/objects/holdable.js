import { Component } from '../../world/entity/entity-object.js';
import { Rolling } from './rolling.js';

// 手に持つ・置く・投げる
//   offset : 手からのずれ { right?, up?, forward? }（m）
//   surface: (position) => 置いたときの物の高さ（m）。全員の画面で同じ値を返すこと。
//            省略すると、置いた人の足元の高さ。null なら手を離した高さのまま。Rolling を付けた物は、手から落ちる
// 持ったまま離れた人の物も、同じように置く
export class Holdable extends Component {
  static state = { heldBy: null };
  static actions = {
    pickUp: { label: 'object.pickUp', when: (part) => part.state.heldBy === null },
    putDown: { label: 'object.putDown', when: (part, player) => part.state.heldBy === player.id },
    throw: { label: 'object.throw', when: (part, player) => part.throwSpeed > 0 && part.state.heldBy === player.id }
  };

  constructor({ throwSpeed = 0, throwLift = 3.8, offset, surface } = {}) {
    super();
    Object.assign(this, { throwSpeed, throwLift, offset, surface });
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
    this.settle(player);
  }
  throw(player) {
    if (this.state.heldBy !== player.id) return this.refuse('object.notHeld');
    this.release();
    const { x, z } = player.forward;
    this.object.velocity = { x: x * this.throwSpeed, y: this.throwLift, z: z * this.throwSpeed };
  }
  playerLeft(player) {
    if (this.state.heldBy !== player.id) return;
    this.release();
    this.settle(player);
  }
  settle(player) {
    const { object, surface } = this;
    if (surface === null || object.component(Rolling)) return;
    const { x, y, z } = object.position;
    object.position = { x, y: surface ? surface({ x, y, z }) : player.position?.y ?? y, z };
  }
  release() {
    this.state.heldBy = null;
    this.object.follow(null);
  }
}
