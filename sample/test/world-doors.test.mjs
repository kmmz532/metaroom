import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import worldDoors from '../plugins/world-doors/index.js';
import { GARDEN } from '../rooms/garden/garden-origin.js';
import { GATE_SITES, sitePoint } from '../rooms/garden/gate-sites.js';
import { clampStairwellCamera, inStairwell, stairLine, stairwellCeiling, STAIRWELL } from '../rooms/garden/stairwell-site.js';
import { easedDoor } from '../world-door.js';
import { WORLD_GATES } from '../world-gates.js';

const inWorld = (right, forward, y) => {
  const p = sitePoint(GATE_SITES.station, right, forward);
  return new THREE.Vector3(GARDEN.x + p.x, y, GARDEN.z + p.z);
};

test('a door opens for a visitor who comes near, and closes behind one who leaves', () => {
  let shown = 0, frame;
  const door = easedDoor(1, share => { shown = share; }), position = new THREE.Vector3(0, 0, 5);
  worldDoors({
    player: { group: { position } }, currentRoom: () => 'room',
    // near が undefined でも、既定の距離で開く
    doors: [{ id: 'a', room: 'room', near: undefined, anchor: { x: 0, y: 0, z: 0 }, door: () => door }]
  }).setup({ hooks: { on: (_name, fn) => { frame = fn; } }, plugin: () => null });
  const run = () => { for (let i = 0; i < 30; i++) frame(0.05); };
  run();
  assert.equal(shown, 0);
  position.z = 2;
  run();
  assert.equal(shown, 1);
  position.z = 5;
  run();
  assert.equal(shown, 0);
});

test('the confirmation of the subway waits at the foot of the stairs', () => {
  const { at, reach, rise } = WORLD_GATES.find(({ id }) => id === 'station');
  assert.equal(at.y, STAIRWELL.floor);
  assert.ok(rise < -STAIRWELL.floor, 'not from the ground above');
  const { z } = inStairwell(at);
  assert.ok(z + reach < STAIRWELL.foot && z > STAIRWELL.back);
});

test('the ceiling and the camera stay within the stairwell', () => {
  const landing = (STAIRWELL.foot + STAIRWELL.door) / 2, feet = inWorld(0, landing, STAIRWELL.floor);
  assert.equal(stairwellCeiling(feet), STAIRWELL.ceiling);
  assert.equal(stairwellCeiling(inWorld(0, landing, 0)), Infinity, 'on the lawn above the landing');
  assert.equal(stairLine(STAIRWELL.foot - 1), STAIRWELL.floor);
  const head = inWorld(0, landing, STAIRWELL.floor + 1.6);
  for (const [right, forward] of [[4, 0], [-4, 0], [0, -4], [0, 4], [3, 3]]) {
    const camera = clampStairwellCamera(inWorld(right, landing + forward, -1), head, feet, 0.3), at = inStairwell(camera);
    assert.ok(Math.abs(at.x) < STAIRWELL.half && at.z > STAIRWELL.back && at.y > stairLine(at.z), JSON.stringify(at));
  }
});
