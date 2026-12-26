// 庭の旅館の入口。Extrapackの whichShoji({ entrance }) に渡す
import { ENTRANCE_OPENING_X } from '../../../extrapack/src/rooms/which-shoji/entrance.js';
import { GARDEN } from './layout.js';
import { RYOKAN_SITE } from './ryokan-site.js';

const x = GARDEN.x + RYOKAN_SITE.x, facade = GARDEN.z + RYOKAN_SITE.z + RYOKAN_SITE.depth / 2;
export const RYOKAN_ENTRANCE = {
  room: 'garden', object: 'ryokan-garden-entrance', door: { x: x + ENTRANCE_OPENING_X, z: facade },
  outside: { x: x + ENTRANCE_OPENING_X, z: facade + 1 }, outsideDoor: { x: x + ENTRANCE_OPENING_X, z: facade + .42 },
  gate: { x, z: GARDEN.z + RYOKAN_SITE.entranceZ }, returnPosition: { x, z: GARDEN.z + RYOKAN_SITE.returnZ }
};
