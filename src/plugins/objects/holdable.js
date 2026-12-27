import { Component } from '../../world/entity/entity-object.js';
import { Rolling } from './rolling.js';

// 手に持つ・置く・投げる
// 持っている間は、腕を前へ出して握る姿勢になり、物は手のひらに合う。片手に持てる物は1つ
//   offset : 手のひらからのずれ { right?, up?, forward? }（m）
//   arm    : false で、腕の姿勢を変えない（専用の動きを付ける物に使う）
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

  constructor({ throwSpeed = 0, throwLift = 3.8, offset, surface, arm = true } = {}) {
    super();
    Object.assign(this, { throwSpeed, throwLift, offset, surface, arm });
  }

  pickUp(player) {
    if (this.state.heldBy) return this.refuse('object.held');
    if (this.world.components(Holdable).some((part) => part.state.heldBy === player.id)) return this.refuse('object.handFull');
    this.state.heldBy = player.id;
    this.object.velocity = { x: 0, y: 0, z: 0 };
    this.object.follow(player.point('rightHand'), { ...this.offset, arm: this.arm });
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
