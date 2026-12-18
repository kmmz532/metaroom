// 手に持った物と腕の向きをキーで変える。持ち物を替えると正面に戻る
import { clampHeldAim } from '../avatar/held.js';

const SPEED = [1.6, 1.6, 2.2]; // rad/s（左右・上下・傾き）
const KEYS = [
  ['heldLeft', 'heldRight'],
  ['heldUp', 'heldDown'],
  ['heldTiltRight', 'heldTiltLeft']
];

export function createHeldAim({ current, pressed, onPick = () => {} }) {
  const manualSource = Symbol('manual-arm');
  let manual = false;
  let item = null;
  let aim = clampHeldAim();
  return {
    value: () => aim,
    manualAvailable: () => current() === null,
    manualActive: () => manual && current() === null,
    setManual(enabled) {
      manual = Boolean(enabled) && current() === null;
      return manual;
    },
    update(dt) {
      const held = current();
      if (held !== null) manual = false;
      const source = held ?? (manual ? manualSource : null);
      if (source !== item) {
        item = source;
        aim = clampHeldAim();
        if (item !== null) onPick();
      }
      if (item === null) return;
      const turn = KEYS.map(([plus, minus]) => Number(pressed(plus)) - Number(pressed(minus)));
      if (turn.some(Boolean)) aim = clampHeldAim(aim.map((v, i) => v + turn[i] * SPEED[i] * dt));
    }
  };
}
