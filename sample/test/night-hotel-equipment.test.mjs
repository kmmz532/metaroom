import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beamAim, createEquipment, mergeEquipmentPose } from '../plugins/night-hotel/item-draw.js';

const run = (item, selected, allowed, seconds) => {
  let ready = 0;
  for (let t = 0; t < seconds; t += 0.05) ready += item.update(selected, allowed, 0.05);
  return ready;
};

test('an item is drawn, becomes usable once, and is put away before another one appears', () => {
  const item = createEquipment();
  item.update('F', true, 0.05);
  assert.deepEqual(item.action(true), { hotelHeld: '', hotelLight: false, hotelLightDraw: 0.08, hotelBeam: false });
  assert.equal(run(item, 'F', true, 1), 1);
  assert.deepEqual(item.action(true), { hotelHeld: 'F', hotelLight: true, hotelLightDraw: 1, hotelBeam: true });
  assert.equal(item.action(false).hotelBeam, false);
  item.update('L', true, 0.05);
  assert.equal(item.held, 'F');
  run(item, 'L', true, 2);
  assert.deepEqual(item.action(true), { hotelHeld: 'L', hotelLight: false, hotelLightDraw: 1, hotelBeam: false });
});

test('a busy hand shows only the tool in use', () => {
  const item = createEquipment();
  run(item, 'F', true, 1);
  item.update('F', false, 0.05);
  assert.deepEqual(item.action(true, 'K'), { hotelHeld: 'K', hotelLight: false, hotelLightDraw: 0, hotelBeam: false });
});

test('the beam direction stays within one turn', () => {
  assert.ok(Math.abs(beamAim(Math.PI * 3, 0.2).hotelBeamYaw) <= Math.PI);
});

test('hotel equipment preserves other held items for local and remote poses', () => {
  const penPose = { heldRight: 0.8, penGrip: 0.8, heldAim: [0.3, -0.2, 0.1] };
  assert.deepEqual(mergeEquipmentPose(penPose, 0), penPose);
  assert.deepEqual(mergeEquipmentPose(penPose, 0.4), penPose);
  assert.equal(mergeEquipmentPose(penPose, 1).heldRight, 1);
  assert.equal(mergeEquipmentPose({}, 0.6).heldRight, 0.6);
});
