import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createLStairs, createStairs } from '../src/plugins/stairs/index.js';
import { findOverlaps } from '../src/world/overlap-check.js';

const materials = () => Object.fromEntries(['body', 'tread', 'railTop', 'rail', 'trim', 'runner']
  .map((name, i) => [name, new THREE.MeshStandardMaterial({ color: 0x222222 * (i + 1), map: new THREE.Texture() })]));
const overlaps = (stairs) => findOverlaps(new THREE.Group().add(stairs.group));

test('階段の部品は、同じ面で重ならない', () => {
  assert.deepEqual(overlaps(createStairs({ height: 3, steps: 26, runner: true, materials: materials() })), []);
  for (const turn of ['left', 'right'])
    for (const upperOuterRail of [true, false])
      assert.deepEqual(overlaps(createLStairs({
        height: 2.8, steps: 26, lowerSteps: 6, tread: 0.26, width: 1.2, turn, upperOuterRail, runner: true, materials: materials()
      })), [], `${turn} ${upperOuterRail}`);
});
