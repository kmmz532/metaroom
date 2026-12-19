import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createShojiRun } from '../plugins/which-shoji/game.js';
import { createWhichShoji } from '../rooms/which-shoji/index.js';
import { chapterAt, createShojiPlan, roomCentre, SHOJI_ORIGIN } from '../rooms/which-shoji/layout.js';

test('the streamed world keeps a bounded door set including on checkpoint resume and backward travel', () => {
  const previous = globalThis.document;
  const context = new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => context }) };
  const scene = new THREE.Group(), world = createWhichShoji(scene);
  const camera = { position: { y: 1.5 } }, plan = createShojiPlan(73);
  try {
    world.reset(plan);
    for (const _step of world.build()) { /* exhaust the initial incremental build */ }
    assert.ok(world.terminal());
    assert.equal(world.doors.length, 6);
    assert.equal(world.chests.length, 3);
    // Mats and the underlying wide wooden slabs must not share a top plane.
    const matTops = [], slabTops = [];
    scene.traverse(node => {
      if (!node.isMesh) return;
      if (node.scale.y === .024 && node.material?.map) matTops.push(node.position.y + node.scale.y / 2);
      if (node.position.y < 0 && node.scale.x === 8.4 && node.scale.z === 7.2 && node.scale.y === .10) slabTops.push(node.position.y + node.scale.y / 2);
    });
    assert.ok(matTops.length && slabTops.length);
    assert.ok(Math.min(...matTops) > Math.max(...slabTops) + .01);
    world.markProgress(55);
    for (const i of [1, 2, 50, 51, 49, 0]) {
      world.update(.016, camera, i);
      assert.ok(world.doors.length <= 20);
      for (const door of world.doors) assert.equal(door.correct, plan[door.room].crests[door.index] === plan[door.room].clue);
    }
    assert.ok(world.terminal());
    // A missing-crest room shows both wrong crests, one scroll on each wall.
    world.update(.016, camera, 3);
    const shelter = world.shelters.find(s => s.room === 3);
    assert.ok(shelter);
    assert.ok(world.isHidden(3, { ...shelter.position, y: 0 }));
    assert.equal(world.isHidden(3, { ...shelter.target, y: 0 }), false);
    const missingRoom = plan.findIndex((room, i) => i >= 40 && i < 80 && room.mode === 'puzzle' && room.rule === 'missing');
    assert.ok(missingRoom >= 40);
    world.update(.016, camera, missingRoom);
    const wrong = world.doors.filter(d => d.room === missingRoom && !d.correct);
    const scrolls = [];
    scene.traverse(node => {
      if (node.name === 'which-shoji-clue' && Math.abs(node.position.z - roomCentre(missingRoom)) < .2) scrolls.push(node);
    });
    assert.equal(scrolls.length, 2);
    assert.equal(Math.sign(scrolls[0].position.x), -Math.sign(scrolls[1].position.x));
    assert.deepEqual(new Set(scrolls.map(node => node.material)), new Set(wrong.map(door => door.marker.material)));
    world.update(.016, camera, 81);
    const mask = world.doors.find(d => d.room === 81 && !d.correct);
    mask.open = true; mask.timeout = chapterAt(81).wrongSeconds;
    world.update(.15, camera, 81);
    assert.equal(mask.shadow.visible, true);
    assert.ok(mask.shadow.scale.x > 1);
    assert.notEqual(mask.shadow.material, wrong[0].shadow.material);
    world.update(.15, camera, 81, true);
    assert.equal(mask.shadow.scale.x, 1);
    world.update(5, camera, 81);
    assert.equal(mask.shadow.visible, false);
    world.reset(plan, 62);
    const sealRun = createShojiRun(73, 62);
    const sequence = sealRun.plan[62];
    assert.equal(world.doors.filter(d => d.room === 62).length, 5);
    const first = sequence.crests.indexOf(sequence.order[0]);
    assert.equal(sealRun.select(62, first), 'seal');
    world.update(.15, camera, 62, false, sealRun);
    const confirmed = world.doors.find(d => d.room === 62 && d.index === first);
    assert.equal(confirmed.seal.visible, true);
    assert.equal(confirmed.shadow.visible, false);
    assert.ok(world.colliders().includes(confirmed.collision));
    world.reset(plan, 50);
    const chase = createShojiRun(73, 50);
    chase.visit(50); chase.tick(2.5, { room: 50, progress: .4 });
    world.update(.016, camera, 50, false, chase);
    const low = world.colliders().find(c => c.crouchPass);
    assert.ok(low);
    assert.equal(world.colliders(true).some(c => c.crouchPass), false);
    assert.ok(world.lowClearance({ x: SHOJI_ORIGIN.x, z: SHOJI_ORIGIN.z + roomCentre(50) - .35 }));
    assert.ok(scene.children.some(node => node.visible && typeof node.userData.animate === 'function'));
    world.reset(plan, 90);
    world.update(.016, camera, 90);
    assert.equal(world.terminal(), null);
    assert.ok(world.doors.every(d => d.room >= 90));
    assert.ok(world.doors.every(d => !d.open));
    world.markProgress(100);
    world.update(.016, camera, 100);
    assert.ok(world.doors.every(d => d.room >= 98));
    assert.ok(world.doors.filter(d => d.correct).every(d => d.open));
  } finally {
    world.dispose();
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});
