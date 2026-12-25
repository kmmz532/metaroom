import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createPassage } from '../plugins/which-shoji/passage.js';
import { createShojiRun } from '../plugins/which-shoji/game.js';
import { createEntrance } from '../rooms/which-shoji/entrance.js';

const material = new THREE.MeshBasicMaterial();
const build = () => createEntrance(new THREE.Group(), {
  wood: material, paper: material, pale: material, cloth: material, beyond: material,
  box(parent, mat, x, y, z, w, h, d) { const made = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); made.position.set(x, y, z); parent.add(made); return made; },
  mesh(parent, geometry, mat, x, y, z) { const made = new THREE.Mesh(geometry, mat); made.position.set(x, y, z); parent.add(made); return made; }
});

test('the entrance opens before anyone walks through it and closes behind them', () => {
  const outer = build(), inner = build(), at = { x: 0, z: 2 }, log = [];
  const passage = createPassage({
    reach: handle => { assert.equal(handle, outer.handle); log.push('reach'); }, sound: () => log.push('slide'),
    walkTo(target, dt) {
      const dx = target.x - at.x, dz = target.z - at.z, distance = Math.hypot(dx, dz), step = Math.min(distance, dt * 1.65);
      if (distance) { at.x += dx / distance * step; at.z += dz / distance * step; }
      return distance - step < .015;
    }
  });
  const leave = passage.leave(() => outer, { x: .7, z: 1 }, { x: .7, z: .4 }), shut = outer.leaf.position.x;
  let steps = 0;
  while (!leave(1 / 60)) {
    outer.update(1 / 60);
    assert.equal(passage.walking(), true, 'the portal must keep frames running during reach/open as well as walking');
    if (at.z < .9) assert.ok(outer.leaf.position.x < -.6, 'the door is open while walking through');
    assert.ok(++steps < 400);
  }
  assert.deepEqual(log, ['reach', 'slide']);
  assert.equal(outer.leaf.position.x, shut);
  Object.assign(at, { x: .7, z: .4 });
  const arrive = passage.arrive(() => inner, { x: 0, z: 3 });
  arrive(1 / 60);
  assert.ok(inner.leaf.position.x < -.6);
  let swayed = 0;
  for (steps = 0; !arrive(1 / 60); steps++) { inner.update(1 / 60); swayed = Math.max(swayed, Math.abs(inner.flaps[0].rotation.x)); assert.ok(steps < 400); }
  for (let i = 0; i < 400; i++) inner.update(1 / 60);
  assert.ok(swayed > .1);
  assert.equal(inner.leaf.position.x, shut);
  assert.equal(inner.moving(), false);
  assert.equal(passage.walking(), false);
  // Without a built entrance the portal still works.
  assert.equal(passage.leave(() => null, at, at)(1 / 60), true);
});

test('every door of room 001 leads on without a mistake, and only the chosen one is remembered', () => {
  for (let seed = 0; seed < 30; seed++) for (const door of [0, 1, 2]) {
    const run = createShojiRun(seed, 0, 'hard');
    assert.equal(run.plan[0].crests.indexOf(run.plan[0].clue), 1);
    assert.equal(run.select(0, door), 'correct');
    assert.deepEqual([run.next, run.mistakes, run.encounter, run.firstDoor], [1, 0, null, door]);
    const guest = createShojiRun(seed, 0, 'hard');
    assert.ok(guest.applySnapshot(run.snapshot()));
    assert.equal(guest.firstDoor, door);
  }
});
