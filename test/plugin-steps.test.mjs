import assert from 'node:assert/strict';
import test from 'node:test';
import { createPluginHost } from '../src/plugins.js';

const slow = () => { const until = performance.now() + 9; while (performance.now() < until); };

test('*setup は、yield の所で区切って組み立てる', async () => {
  const host = createPluginHost();
  const log = [];
  host.use({ id: 'room', *setup() { log.push('a'); yield; log.push('b'); slow(); yield; log.push('c'); return { made: 3 }; } });
  assert.deepEqual(log, ['a'], '最初の yield までは、すぐに行う');
  assert.equal(host.building, true);
  const between = [];
  const timer = setInterval(() => between.push(log.length), 1);
  await host.built();
  clearInterval(timer);
  assert.deepEqual(log, ['a', 'b', 'c']);
  assert.ok(between.includes(2), '区切りの間に、ほかの処理が動く');
  assert.equal(host.building, false);
  assert.equal(host.plugins.get('room').made, 3);
});

test('yield のない *setup は、その場で終わる', () => {
  const host = createPluginHost();
  // biome-ignore lint/correctness/useYield: yield がない場合の試験
  host.use({ id: 'room', *setup() { return { made: 1 }; } });
  assert.equal(host.building, false);
  assert.equal(host.plugins.get('room').made, 1);
});

test('組み立ての途中で外すと、残りを行わず、登録を取り消す', async () => {
  const host = createPluginHost();
  let rest = false, undone = false;
  host.use({ id: 'room', *setup(context) { context.onDispose(() => (undone = true)); yield; rest = true; } });
  host.unload('room');
  await host.built();
  assert.equal(rest, false);
  assert.equal(undone, true);
});

test('組み立てに失敗したら、理由を出し、待っている処理を止めない', async (t) => {
  const shown = t.mock.method(console, 'error', () => {});
  const host = createPluginHost();
  host.use({ id: 'room', *setup() { yield; throw new Error('壊れた区域'); } });
  await host.built();
  assert.equal(host.building, false);
  assert.equal(host.plugins.has('room'), false);
  assert.match(shown.mock.calls[0].arguments[1].message, /壊れた区域/);
});
