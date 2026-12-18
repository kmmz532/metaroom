import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemory } from '../plugins/ai-companion/memory.js';

test('memory retains bounded outcomes across rooms and clears on reset', () => {
  const memory = createMemory({capacity:3});
  memory.remember(1,'search','failed');
  memory.remember(1,'key','success');
  memory.remember(2,'survey','blocked');
  memory.remember(2,'door','success');
  assert.deepEqual(memory.recall(2), {
    current:[{action:'survey',result:'blocked'},{action:'door',result:'success'}],
    previous:[{action:'key',result:'success'}]
  });
  memory.clear();
  assert.deepEqual(memory.recall(2), {current:[],previous:[]});
});
