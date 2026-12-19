import * as THREE from 'three';
import { displayModel } from './items.js';

const WIDTH = 1.34, DEPTH = .30, STEP = .25;

// The goods of a lounge shop on its reception desk: a lined tray, a cash box and a sign.
// Returns one node per stock slot, so that the game can hide what was sold.
export function shopCounter({ box, shape, plaque }, parent, palette, { x, y, z, stock, mirror }) {
  const at = new THREE.Group();
  at.position.set(x, y, z);
  parent.add(at);
  box(at, palette.red, 0, .010, 0, WIDTH, .020, DEPTH);
  for (const side of [-1, 1]) {
    box(at, palette.wood, 0, .018, side * (DEPTH / 2 + .010), WIDTH + .040, .036, .020);
    box(at, palette.wood, side * (WIDTH / 2 + .010), .018, 0, .020, .036, DEPTH);
  }
  for (let i = 1; i < stock.length; i++) box(at, palette.gold, (i - stock.length / 2) * STEP, .0215, 0, .006, .005, DEPTH - .02);
  // The cash box stands behind the tray, next to the sign.
  box(at, palette.trim, .10, .060, -.30, .25, .120, .17);
  box(at, palette.wood, .10, .128, -.30, .27, .018, .19);
  box(at, palette.gold, .10, .075, -.211, .040, .045, .010);
  shape(at, palette.gold, 'shop:coin', () => new THREE.CylinderGeometry(.016, .016, .004, 22), .04, .139, -.27);
  shape(at, palette.gold, 'shop:coin', () => new THREE.CylinderGeometry(.016, .016, .004, 22), .044, .143, -.268);
  shape(at, palette.gold, 'shop:coin', () => new THREE.CylinderGeometry(.016, .016, .004, 22), .085, .139, -.285);
  for (const side of [-1, 1]) box(at, palette.gold, side * .12 - .10, .055, -.185, .014, .110, .014);
  plaque(at, 'SHOP', -.10, .185, -.185, .34, mirror);
  return stock.map((kind, index) => {
    const slot = new THREE.Group();
    slot.position.set((index - (stock.length - 1) / 2) * STEP, .020, 0);
    // Long tools lie across the tray.
    if (kind === 'lockpick' || kind === 'glowstick') slot.rotation.y = .25;
    slot.add(displayModel(kind));
    at.add(slot);
    return { kind, index, node: slot };
  });
}
