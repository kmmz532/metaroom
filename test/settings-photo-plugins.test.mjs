import assert from 'node:assert/strict';
import test from 'node:test';
import settings from '../src/plugins/settings/index.js';
import photo from '../src/plugins/photo/index.js';

function fakeContext(extra = {}) {
  const buttons = [];
  const disposers = [];
  return {
    buttons,
    dispose: () => disposers.forEach((fn) => fn()),
    context: {
      t: (key) => key,
      settings: { open: () => { extra.opened = (extra.opened ?? 0) + 1; } },
      ui: { frame: { addButton: (spec) => {
        const button = { ...spec, removed: false, parentNode: {},
          remove() { this.removed = true; } };
        buttons.push(button);
        return button;
      } } },
      onDispose: (fn) => disposers.push(fn),
      ...extra.context
    }
  };
}

test('settingsプラグインは歯車ボタンを出し、押すと設定を開き、外すと消える', () => {
  const prev = globalThis.document;
  globalThis.document = { getElementById: () => null };
  try {
    const extra = {};
    const { context, buttons, dispose } = fakeContext(extra);
    const api = settings().setup(context);
    assert.equal(buttons.length, 1);
    assert.equal(buttons[0].id, 'btn-settings');
    assert.equal(buttons[0].area, 'toolbarEnd');
    buttons[0].onClick();
    assert.equal(extra.opened, 1);
    assert.equal(api.button, buttons[0]);
    dispose();
    assert.equal(buttons[0].removed, true);
  } finally {
    if (prev === undefined) delete globalThis.document; else globalThis.document = prev;
  }
});

test('photoプラグインは写真ボタンを出し、押すと切り替え、外すと消える', () => {
  const prev = globalThis.document;
  globalThis.document = { getElementById: () => null };
  try {
    let toggled = 0;
    const player = { photo: { toggle: () => toggled++, state: { active: false } } };
    const { context, buttons, dispose } = fakeContext({ context: { player } });
    photo().setup(context);
    assert.equal(buttons[0].id, 'btn-photo');
    assert.equal(buttons[0].area, 'view');
    buttons[0].onClick();
    assert.equal(toggled, 1);
    dispose();
    assert.equal(buttons[0].removed, true);
    // playerなしでは理由付きエラー
    const bare = fakeContext();
    assert.throws(() => photo().setup(bare.context), /createPlayer の後/);
    assert.throws(() => settings({ nope: 1 }), /不明なオプション/);
    assert.throws(() => photo({ nope: 1 }), /不明なオプション/);
  } finally {
    if (prev === undefined) delete globalThis.document; else globalThis.document = prev;
  }
});
