import assert from 'node:assert/strict';
import test from 'node:test';
import reporter from '../scripts/failure-only-reporter.mjs';

test('failure reporter distinguishes actual failures and explicitly marked TODOs', async () => {
  const chunks = [];
  for await (const chunk of reporter([
    { type: 'test:fail', data: { name: 'actual failure', details: { error: 'test error' } } },
    { type: 'test:fail', data: { name: 'pending acceptance', todo: 'not implemented' } },
    { type: 'test:pass', data: { name: 'resolved gap', todo: 'verify' } },
    { type: 'test:pass', data: { name: 'ordinary success' } }
  ])) chunks.push(chunk);
  const output = chunks.join('');
  assert.match(output, /FAIL actual failure/);
  assert.match(output, /1 failing test\(s\)/);
  assert.match(output, /TODO \(not passing\): pending acceptance/);
  assert.match(output, /TODO \(passed, review designation\): resolved gap/);
  assert.doesNotMatch(output, /ordinary success/);
});
