import test from 'node:test';
import assert from 'node:assert/strict';
import codeLab, { createCodeLabPhysics, getCodeLabCompletions } from '../src/plugins/code-lab/index.js';

test('code-lab plugin requires group and player with a reason', () => {
  const plugin = codeLab({ x: 0, z: 0 });
  assert.equal(plugin.id, 'code-lab');
  assert.throws(() => plugin.setup({ hooks: {}, render: {} }), /group と player/);
});

test('code-lab parts are usable without the panel', () => {
  assert.equal(typeof createCodeLabPhysics, 'function');
  assert.ok(getCodeLabCompletions('objects.').length > 0);
});
