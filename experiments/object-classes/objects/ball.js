import { EntityObject } from '../core/entity.js';
import { Holdable } from '../plugins/holdable.js';
import { Rolling } from '../plugins/rolling.js';

export class Ball extends EntityObject {
  components = [
    new Holdable({ throwSpeed: 6 }),
    new Rolling({ radius: 0.23, bounce: 0.65 })
  ];
}

export class Mug extends EntityObject {
  components = [new Holdable()];
}
