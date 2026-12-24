// Minimal creator example: a shared counter device built only on the public
// 'metaroom/world' entry. Copy this folder as a starting point.
import { EntityObject } from 'metaroom/world';

export const COUNTER_MAX = 10;

export class Counter extends EntityObject {
  static state = { count: 0 };
  static actions = { increment: { label: '+1' }, reset: { label: 'Reset' } };

  increment() {
    if (this.state.count >= COUNTER_MAX) return this.refuse('Maximum reached');
    this.state.count++;
  }
  reset() { this.state.count = 0; }
}
