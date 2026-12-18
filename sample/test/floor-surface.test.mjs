import test from 'node:test';
import assert from 'node:assert/strict';
import { surfaceAt } from '../rooms/garden/layout.js';

test('garden floors: paving, lawn, the stage deck and furniture tops', () => {
  assert.equal(surfaceAt(0, 2), 'stone');
  assert.equal(surfaceAt(-20, 18), 'grass');
  assert.equal(surfaceAt(19.4, 13), 'wood');
  assert.equal(surfaceAt(0, 2, 0.54), 'wood');
});
