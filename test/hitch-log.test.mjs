import assert from 'node:assert/strict';
import test from 'node:test';
import { createHitchLog } from '../src/hitch-log.js';

test('records a frame that throws and rethrows the original error', () => {
  let time = 0;
  const info = { programs: [], memory: { textures: 0 } };
  const seen = [];
  const log = createHitchLog({ renderer: { info }, now: () => time, onHitch: (entry) => seen.push(entry) });
  const failure = new Error('render failed');

  assert.throws(() => log.measure(() => {
    time += 73;
    throw failure;
  }), (error) => error === failure);

  assert.deepEqual(seen, [{
    at: 0,
    gap: 0,
    work: 73,
    programs: 0,
    textures: 0,
    error: { name: 'Error', message: 'render failed' }
  }]);
  assert.deepEqual(log.entries(), seen);
});

test('records slow frames without changing paced-gap handling', () => {
  let time = 0;
  const info = { programs: [], memory: { textures: 0 } };
  const log = createHitchLog({ renderer: { info }, now: () => time });
  log.measure(() => { time += 51; });
  assert.equal(log.entries().length, 1);
  time = 200;
  log.measure(() => { time += 1; }, { paced: true });
  assert.equal(log.entries().length, 1);
});
