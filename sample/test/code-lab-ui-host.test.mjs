import test from 'node:test';
import assert from 'node:assert/strict';
import { createCodeLabUIHost } from '../plugins/code-lab/ui-host.js';

test('UIパネルの破棄失敗時は状態を保持し、他パネルの破棄も続行する', () => {
  const panels = [];
  const uiHost = createCodeLabUIHost({
    group: {},
    hooks: {},
    camera: {},
    localPlayer: { group: { position: { x: 0, z: 0 } } },
    bx: 0,
    bz: 0,
    createHologram: () => {
      const panel = {
        disposeCalls: 0,
        shouldFail: false,
        setContent() {},
        dispose() {
          this.disposeCalls++;
          if (this.shouldFail) throw new Error('dispose failed');
        }
      };
      panels.push(panel);
      return panel;
    }
  });

  uiHost.createPanel('first');
  uiHost.createPanel('second');
  panels[0].shouldFail = true;

  assert.throws(() => uiHost.removePanel('first'), /dispose failed/);
  assert.equal(uiHost.hasPanels(), true, '破棄失敗したパネルの管理情報を保持する');

  assert.throws(() => uiHost.dispose(), AggregateError);
  assert.equal(panels[0].disposeCalls, 2, '失敗したパネルの破棄を試みる');
  assert.equal(panels[1].disposeCalls, 1, '先行パネルの失敗後も残りを破棄する');
  assert.equal(uiHost.hasPanels(), true, '失敗したパネルのみ残る');

  panels[0].shouldFail = false;
  uiHost.dispose();
  assert.equal(panels[0].disposeCalls, 3);
  assert.equal(uiHost.hasPanels(), false);
});
