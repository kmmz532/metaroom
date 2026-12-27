import test from 'node:test';
import assert from 'node:assert/strict';
import { createFactoryState } from '../rooms/fambia-factory/state.js';

test('legacy machine counters reject unsafe integer assignments', () => {
  const state = createFactoryState();

  state.furnace.buffer = Number.MAX_SAFE_INTEGER + 1;
  assert.equal(state.furnace.inputs['raw-ore'] ?? 0, 0);
  state.furnace.buffer = Number.MAX_SAFE_INTEGER;
  assert.equal(state.furnace.buffer, Number.MAX_SAFE_INTEGER);
  state.furnace.buffer = Infinity;
  assert.equal(state.furnace.buffer, Number.MAX_SAFE_INTEGER);

  state.furnace.output = Number.MAX_SAFE_INTEGER + 1;
  assert.equal(state.furnace.outputs['metal-ingot'] ?? 0, 0);
  state.furnace.output = Number.MAX_SAFE_INTEGER;
  assert.equal(state.furnace.output, Number.MAX_SAFE_INTEGER);
  state.furnace.output = 1.5;
  assert.equal(state.furnace.output, Number.MAX_SAFE_INTEGER);
});