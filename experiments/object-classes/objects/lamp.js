import { EntityObject } from '../core/entity.js';

export class Lamp extends EntityObject {
  static state = { on: true };
  static actions = { toggle: { label: '点灯切替' } };

  toggle() {
    this.state.on = !this.state.on;
  }
}

export class ColorLamp extends Lamp {
  static state = { color: 'white' };
  static actions = { changeColor: { label: '色を変える' } };

  changeColor() {
    this.state.color = this.state.color === 'white' ? 'orange' : 'white';
  }
}
