import test from 'node:test';
import assert from 'node:assert/strict';
import { createCodeLabRuntime } from '../plugins/code-lab/runtime.js';

test('最後のUIパネルが閉じられたら完了済みWorkerを終了する', async () => {
  const OriginalWorker = globalThis.Worker;
  let worker;
  class FakeWorker {
    constructor() { worker = this; this.terminated = false; this.messages = []; }
    postMessage(message) { this.messages.push(message); }
    terminate() { this.terminated = true; }
    emit(data) { this.onmessage?.({ data }); }
  }
  globalThis.Worker = FakeWorker;

  let hasPanels = false;
  const uiHost = {
    hasPanels: () => hasPanels,
    removePanel: () => { hasPanels = false; return true; },
    dispose() { hasPanels = false; }
  };
  const runtime = createCodeLabRuntime({
    group: { add() {}, remove() {} },
    player: { group: { position: { x: 0, z: 0 }, rotation: { y: 0 } } },
    hooks: { filter: () => () => {}, on: () => () => {} },
    uiHost
  });

  try {
    const result = runtime.run('');
    hasPanels = true;
    worker.emit({ type: 'complete', error: null });
    assert.equal(await result, null);
    assert.equal(runtime.running, false);
    assert.equal(worker.terminated, false, 'パネルが残っている間はWorkerを維持する');

    worker.emit({ type: 'ui-panels-idle' });
    assert.equal(worker.terminated, false, 'パネルが残っている場合は終了しない');

    hasPanels = false;
    worker.emit({ type: 'ui-panels-idle' });
    assert.equal(worker.terminated, true, '最後のパネルが閉じられたらWorkerを終了する');
  } finally {
    runtime.dispose();
    globalThis.Worker = OriginalWorker;
  }
});


test('UI破棄が失敗してもWorker終了処理と実行状態の解放を完了する', async () => {
  const OriginalWorker = globalThis.Worker;
  let worker;
  class FakeWorker {
    constructor() { worker = this; this.terminated = false; }
    postMessage() {}
    terminate() { this.terminated = true; }
    emit(data) { this.onmessage?.({ data }); }
  }
  globalThis.Worker = FakeWorker;
  const runtime = createCodeLabRuntime({
    group: { add() {}, remove() {} },
    player: { group: { position: { x: 0, z: 0 }, rotation: { y: 0 } } },
    hooks: { filter: () => () => {}, on: () => () => {} },
    uiHost: {
      hasPanels: () => false,
      dispose() { throw new Error('UI dispose failed'); }
    }
  });

  try {
    const result = runtime.run('');
    worker.emit({ type: 'complete', error: { message: 'Execution failed', stack: '' } });
    const error = await result;
    assert.equal(error.message, 'Execution failed');
    assert.equal(runtime.running, false);
    assert.equal(worker.terminated, true);
  } finally {
    runtime.dispose();
    globalThis.Worker = OriginalWorker;
  }
});


test('Worker非対応環境でUIのclear/removeが失敗した場合もコールバックを保持する', async () => {
  const originalWorker = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  delete globalThis.Worker;
  let onEvent;
  let callbackId;
  const logs = [];
  const runtime = createCodeLabRuntime({
    group: { add() {}, remove() {} },
    player: { group: { position: { x: 0, z: 0 }, rotation: { y: 0 } } },
    hooks: { filter: () => () => {}, on: () => () => {} },
    uiHost: {
      createPanel(_id, _options, callback) { onEvent = callback; },
      addElement(_id, element) { callbackId = element.callbackId; },
      clearPanel() { throw new Error('clear failed'); },
      removePanel() { throw new Error('remove failed'); },
      hasPanels: () => true,
      dispose() {}
    }
  });

  try {
    const error = await runtime.run(`
      const panel = ui.panel();
      panel.button('Click', () => console.log('callback-kept'));
      try { panel.clear(); } catch {}
      try { panel.remove(); } catch {}
    `, { onLog: entry => logs.push(entry) });
    assert.equal(error, null);
    assert.ok(callbackId);
    onEvent(callbackId);
    assert.ok(logs.some(entry => entry.text === 'callback-kept'));
  } finally {
    runtime.dispose();
    if (originalWorker) Object.defineProperty(globalThis, 'Worker', originalWorker);
  }
});
