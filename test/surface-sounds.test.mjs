import test from 'node:test';
import { readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { splitFootsteps } from '../src/plugins/audio/index.js';
import { createSitState, createSitting } from '../src/player/sitting.js';

test('footstep assets are grouped by surface', () => {
  const names = ['audio/footstep-1', 'audio/footstep-2', 'audio/footstep-grass-1', 'audio/footstep-grass-2', 'audio/click'];
  const assets = { names: (prefix) => names.filter((name) => name.startsWith(prefix)), url: (name) => name };
  assert.deepEqual(splitFootsteps(assets), { default: names.slice(0, 2), grass: names.slice(2, 4) });
  assert.deepEqual(splitFootsteps(undefined), { default: [] });
});

test('sitting down is announced once, while the hips are lowered onto the seat', () => {
  const actor = new THREE.Group();
  const seated = [];
  const state = createSitState();
  const sitting = createSitting({
    state, actor, onSeated: (seat) => seated.push([seat.floor, state.phase]),
    movement: { jumping: () => false, isProne: () => false, resolveCollisions() {}, advanceGait() {} }
  });
  sitting.sitOnFloor();
  for (let i = 0; i < 120; i++) sitting.update(1 / 60, false);
  assert.equal(state.phase, 'seated');
  assert.deepEqual(seated, [[true, 'lower']]);
});

test('stone floors have no recording of their own, so the default footsteps are heard', () => {
  const names = readdirSync(new URL('../src/plugins/audio/assets/', import.meta.url)).map((file) => `audio/${file.replace(/\.\w+$/, '')}`);
  const steps = splitFootsteps({ names: (prefix) => names.filter((name) => name.startsWith(prefix)), url: (name) => name });
  assert.deepEqual(Object.keys(steps).sort(), ['carpet', 'default', 'grass', 'sand', 'wood']);
  assert.equal(steps.default.length, 3);
});
