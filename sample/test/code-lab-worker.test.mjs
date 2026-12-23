import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as nextTurn } from 'node:timers/promises';
import vm from 'node:vm';
import test from 'node:test';

const workerSource = readFileSync(new URL('../plugins/code-lab/worker.js', import.meta.url), 'utf8');

test('UIパネル作成と要素追加が完了するまでWorkerはcompleteを送らない', async () => {
  const messages = [];
  const self = { postMessage: message => messages.push(message) };
  vm.runInNewContext(workerSource, { self });

  await self.onmessage({ data: {
    type: 'start',
    runId: 1,
    code: `
      const first = ui.panel({ title: 'First' });
      first.text('one');
      const second = ui.panel({ title: 'Second' });
      second.text('two');
    `
  } });

  const calls = () => messages.filter(message => message.type === 'call');
  const respond = async (call, value = true) => {
    await self.onmessage({ data: { type: 'response', id: call.id, value } });
    await nextTurn();
  };

  await nextTurn();
  assert.deepEqual(calls().map(call => call.method), ['ui.create', 'ui.create']);
  assert.equal(messages.some(message => message.type === 'complete'), false);

  await respond(calls()[0]);
  assert.deepEqual(calls().map(call => call.method), ['ui.create', 'ui.create', 'ui.add']);
  assert.equal(messages.some(message => message.type === 'complete'), false);

  await respond(calls()[1]);
  assert.deepEqual(calls().map(call => call.method), ['ui.create', 'ui.create', 'ui.add', 'ui.add']);
  assert.equal(messages.some(message => message.type === 'complete'), false);

  await respond(calls()[2]);
  assert.equal(messages.some(message => message.type === 'complete'), false);
  await respond(calls()[3]);

  assert.equal(messages.filter(message => message.type === 'complete').length, 1);
  assert.equal(messages.find(message => message.type === 'complete').error, null);
});
