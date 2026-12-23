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


test('UI削除に失敗した場合はパネルとコールバックの管理を維持する', async () => {
  const messages = [];
  const self = { postMessage: message => messages.push(message) };
  vm.runInNewContext(workerSource, { self });

  await self.onmessage({ data: {
    type: 'start',
    runId: 2,
    code: `
      const panel = ui.panel({ title: 'Persistent' });
      panel.button('Click', () => console.log('callback-kept'));
      await panel.remove().catch(() => {});
    `
  } });

  const call = async (method) => {
    await nextTurn();
    const message = messages.findLast(item => item.type === 'call' && item.method === method && !item.responded);
    assert.ok(message, method + ' command should be sent');
    message.responded = true;
    return message;
  };
  const create = await call('ui.create');
  await self.onmessage({ data: { type: 'response', id: create.id, value: true } });
  const add = await call('ui.add');
  await self.onmessage({ data: { type: 'response', id: add.id, value: true } });
  const remove = await call('ui.remove');
  await self.onmessage({ data: { type: 'response', id: remove.id, error: 'dispose failed' } });
  await nextTurn();

  const callbackId = messages.find(item => item.type === 'call' && item.method === 'ui.add')?.args.element.callbackId;
  assert.ok(callbackId);
  await self.onmessage({ data: { type: 'ui-event', callbackId } });

  assert.ok(messages.some(item => item.type === 'log' && item.text === 'callback-kept'));
  assert.equal(messages.some(item => item.type === 'ui-panels-idle'), false);
  assert.equal(messages.find(item => item.type === 'complete')?.error?.message, undefined);
});
