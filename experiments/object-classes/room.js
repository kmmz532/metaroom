import { World } from './core/world.js';
import { Ball, Mug } from './objects/ball.js';
import { ColorLamp } from './objects/lamp.js';
import { Quiz } from './objects/quiz.js';

export const HALF = { x: 5, z: 4 };
const { x, z } = HALF;
const colliders = [
  { minX: -x, maxX: x, minZ: -z, maxZ: z, minY: -1, topY: 0 },
  { minX: -x - 1, maxX: -x, minZ: -z, maxZ: z, minY: 0, height: 3 },
  { minX: x, maxX: x + 1, minZ: -z, maxZ: z, minY: 0, height: 3 },
  { minX: -x, maxX: x, minZ: -z - 1, maxZ: -z, minY: 0, height: 3 },
  { minX: -x, maxX: x, minZ: z, maxZ: z + 1, minY: 0, height: 3 }
];

export function createRoom() {
  const world = new World({ colliders, seed: 7 });
  world.add('lamp', new ColorLamp(), { position: [-3, 0, -1] });
  world.add('quiz', new Quiz(), { position: [0, 0, -3] });
  world.add('ball', new Ball(), { position: [0, 0.23, 0.5] });
  world.add('ball-2', new Ball(), { position: [1.2, 0.23, -0.6] });
  world.add('mug', new Mug(), { position: [3, 0, 0] });
  return world;
}
