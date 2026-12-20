import test from 'node:test';
import assert from 'node:assert/strict';
import { createHorrorAtmosphere } from '../plugins/night-hotel/api/atmosphere.js';
import { shojiLighting, shojiVibration } from '../rooms/which-shoji/lighting.js';
import { closetMotionFrame, CLOSET_SECONDS } from '../plugins/which-shoji/shelter-motion.js';

test('horror atmosphere suppresses outdoor light and restores it across overlapping stage transitions', () => {
  const hemisphere = { isHemisphereLight: true, intensity: 1.2 };
  const ceiling = { isDirectionalLight: true, intensity: .5, userData: { shadowIntensity: 1 } };
  const scene = { children: [hemisphere, ceiling], background: 'garden', fog: null };
  const hotel = createHorrorAtmosphere(scene, { background: 'hotel', fog: 'hotel-fog' });
  const ryokan = createHorrorAtmosphere(scene, { background: 'ryokan', fog: 'ryokan-fog', ambient: .22 });
  hotel.enter();
  assert.equal(hemisphere.intensity, .32);
  assert.equal(ceiling.intensity, 0);
  assert.equal(ceiling.userData.shadowIntensity, 0);
  ryokan.enter();
  assert.equal(hemisphere.intensity, .22);
  hotel.leave();
  assert.equal(scene.background, 'ryokan');
  ryokan.setAmbient(.035);
  assert.equal(hemisphere.intensity, .035);
  ryokan.leave();
  assert.equal(hemisphere.intensity, 1.2);
  assert.equal(ceiling.intensity, .5);
  assert.equal(ceiling.userData.shadowIntensity, 1);
  assert.equal(scene.background, 'garden');
  assert.equal(scene.fog, null);
  ryokan.enter();
  hotel.enter();
  ryokan.leave();
  assert.equal(scene.background, 'hotel');
  hotel.leave();
  assert.equal(scene.background, 'garden');
});

test('passing threat extinguishes nearby fixtures and fill, blackout and reduced motion remain dark', () => {
  const run = { isBlackout: () => false, isDimmed: () => false, encounter: null };
  assert.ok(shojiLighting(run, 3).ambient < .32);
  assert.equal(shojiLighting(run, 0).ambient, .32);
  run.encounter = { room: 4, from: 3, kind: 'procession', phase: 'passing', time: 1.3, duration: 2.6 };
  for (const reduced of [true, false]) {
    assert.equal(shojiLighting(run, 3, reduced).scale, .07);
    assert.ok(shojiLighting(run, 3, reduced).ambient < .05);
    assert.ok(shojiLighting(run, 5, reduced).scale < .25);
    assert.equal(shojiLighting(run, 7, reduced).scale, 1);
  }
  run.encounter.phase = 'warning';
  assert.ok(shojiLighting(run, 4, true).scale < .5);
  run.encounter.time = 2;
  assert.ok(shojiLighting(run, 4, true).scale < .5);
  run.encounter.phase = 'gap';
  assert.equal(shojiLighting(run, 4).scale, .2);
  run.encounter = null;
  run.isBlackout = i => i === 3;
  assert.equal(shojiLighting(run, 3).scale, .08);
  assert.ok(shojiLighting(run, 3).ambient < .05);
});

test('vibration follows the apparition as it reaches each room and respects reduced motion', () => {
  const e = { room: 5, from: 3, kind: 'procession', phase: 'passing', time: .4, duration: 3 };
  assert.ok(shojiVibration(e, 3) > shojiVibration(e, 5));
  e.time = 2.5;
  assert.ok(shojiVibration(e, 5) > shojiVibration(e, 3));
  assert.equal(shojiVibration(e, 5, true), 0);
  assert.equal(shojiVibration(e, 10), 0);
});

test('closet entry and exit open fully before movement, then close only after crossing', () => {
  for (const entering of [true, false]) {
    const start = entering ? 0 : 1, end = 1 - start;
    assert.equal(closetMotionFrame(0, entering).travel, start);
    const opening = closetMotionFrame(.15, entering);
    assert.ok(opening.open > 0 && opening.open < 1);
    assert.equal(opening.travel, start);
    const crossing = closetMotionFrame(.6, entering);
    assert.equal(crossing.open, 1);
    assert.ok(crossing.travel > 0 && crossing.travel < 1);
    assert.ok(crossing.walking);
    const closing = closetMotionFrame(1.1, entering);
    assert.equal(closing.travel, end);
    assert.ok(closing.open > 0 && closing.open < 1);
    assert.equal(closetMotionFrame(CLOSET_SECONDS, entering).done, true);
    assert.deepEqual(closetMotionFrame(0, entering, true), { open: 0, travel: end, walking: false, done: true });
  }
});

test('fabric shelters lower the body before crossing the furniture and reverse on exit', async () => {
  const { fabricMotionFrame, FABRIC_SECONDS } = await import('../plugins/which-shoji/shelter-motion.js');
  for (const kind of ['futon', 'table']) {
    const start = fabricMotionFrame(kind, 0, true);
    assert.equal(start.travel, 0);
    const lowering = fabricMotionFrame(kind, FABRIC_SECONDS * .23, true);
    assert.equal(lowering.travel, 0);
    assert.ok(lowering.bend > .5);
    const middle = fabricMotionFrame(kind, FABRIC_SECONDS * .52, true);
    assert.ok(middle.open > .9 && middle.travel > 0 && middle.travel < 1);
    const end = fabricMotionFrame(kind, FABRIC_SECONDS, true);
    assert.equal(end.travel, 1);
    assert.equal(end.open, 0);
    assert.equal(end.settled, 1);
    assert.equal(kind === 'futon' ? end.recline : end.prone, 1);
    for (const key of ['travel', 'bend', 'prone', 'recline', 'open', 'settled']) {
      assert.ok(Math.abs(fabricMotionFrame(kind, FABRIC_SECONDS * .3, true)[key] -
        fabricMotionFrame(kind, FABRIC_SECONDS * .7, false)[key]) < 1e-8);
    }
    assert.equal(fabricMotionFrame(kind, FABRIC_SECONDS, false).travel, 0);
    assert.equal(fabricMotionFrame(kind, 0, false, true).done, true);
  }
});

import { potMotionFrame, POT_CONTACT, POT_RELEASE, POT_IMPACT } from '../rooms/which-shoji/pot-motion.js';
import { packAction, cleanAction } from '../../src/multiplayer/remote-action.js';
import { potThrowAction, sendPotAction, receivePotAction } from '../plugins/which-shoji/pot-motion.js';
test('sealed pot motion contacts, lifts, releases, falls, and finishes without a discontinuity', () => {
  const start = [2,.6,1], impact = [1,.025,1];
  assert.deepEqual(potMotionFrame(start, impact, POT_CONTACT).position, start);
  const beforeRelease = potMotionFrame(start, impact, POT_RELEASE - .00001);
  const release = potMotionFrame(start, impact, POT_RELEASE);
  assert.ok(release.position[1] > start[1]);
  assert.ok(Math.hypot(...release.position.map((v,i) => v - beforeRelease.position[i])) < .001);
  assert.equal(potMotionFrame(start, impact, POT_IMPACT - .01).shattered, false);
  assert.equal(potMotionFrame(start, impact, POT_IMPACT).shattered, true);
  const action = potThrowAction({start,impact});
  assert.ok(action.aim(.5).rightTarget.isVector3);
  assert.equal(potThrowAction({start,impact:[99,0,0]}), null);
});

test('multiplayer pottery motion survives the generic emote codec and rejects invalid world coordinates', () => {
  const params = { start: [2, 1.12, 120], impact: [1.21, .025, 120], gripRadius: .18, impactHeight: .19 };
  const raw = { id: 'shoji-pot-throw', params };
  const packed = sendPotAction(packAction(raw), raw);
  assert.equal(packed.params.start, undefined);
  const decoded = receivePotAction(cleanAction(packed, { isSharedEmote: () => true }), packed);
  assert.deepEqual(decoded.params, params);
  assert.ok(potThrowAction(decoded.params).aim(.6).rightTarget.isVector3);
  assert.equal(receivePotAction(decoded, { shojiPot: { ...params, start: [2, 20, 120] } }).params, null);
  assert.equal(receivePotAction(decoded, { shojiPot: { ...params, impact: [2, 0, 9999] } }).params, null);
  const other = { id: 'wave', params: { low: .2 } };
  assert.equal(sendPotAction(other, raw), other);
  assert.equal(receivePotAction(other, packed), other);
});
