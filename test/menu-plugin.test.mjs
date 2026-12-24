import { test } from 'node:test';
import assert from 'node:assert/strict';
import menu from '../src/plugins/menu/index.js';
import { createPluginHost } from '../src/plugins.js';

function fakeContext(host, buttons) {
  return {
    t: (key) => key,
    ui: {
      frame: {
        addButton: (spec) => {
          const button = { ...spec, remove() { this.removed = true; } };
          buttons.push(button);
          return button;
        },
        toggleHelp() { this.helpToggled = true; }
      }
    },
    menu: {
      add: (group, item) => host.menu.add(group, item),
      toggle() { this.toggled = (this.toggled ?? 0) + 1; },
      open() {},
      close() {},
      state: { open: false }
    },
    settings: { open() { this.opened = true; } },
    register: (type, id, value) => host.registries.register(type, id, value),
    onDispose: (fn) => { fakeContext.dispose = fn; }
  };
}

test('menuプラグインはボタン・操作・キー・標準項目を出し、外すと消える', () => {
  const host = createPluginHost({});
  const buttons = [];
  const previousDocument = globalThis.document;
  globalThis.document = { getElementById: () => null };
  try {
    const plugin = menu();
    assert.equal(plugin.id, 'menu');
    const api = plugin.setup(fakeContext(host, buttons));
    assert.equal(buttons.length, 1);
    assert.equal(buttons[0].id, 'btn-action-menu');
    assert.equal(buttons[0].area, 'view');
    assert.equal(buttons[0].shortcut, 'menu');
    assert.equal(host.registries.of('command').has('menu'), true);
    assert.equal(host.registries.of('keybind').get('menu').key, 'KeyR');
    assert.equal(host.menu.list('root').length, 1);
    assert.equal(host.menu.list('tools').length, 1);
    buttons[0].onClick();
    assert.equal(api.button, buttons[0]);
    fakeContext.dispose();
    assert.equal(buttons[0].removed, true);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test('menuプラグインのオプション検証と items/key の無効化', () => {
  assert.throws(() => menu({ nope: true }), /不明なオプション/);
  assert.throws(() => menu({ key: 1 }), /key は/);
  assert.throws(() => menu({ items: 'yes' }), /items は/);
  const host = createPluginHost({});
  const buttons = [];
  const previousDocument = globalThis.document;
  globalThis.document = { getElementById: () => null };
  try {
    menu({ key: null, items: false, buttonId: null }).setup(fakeContext(host, buttons));
    assert.equal(buttons.length, 0);
    assert.equal(host.registries.of('keybind').has('menu'), false);
    assert.equal(host.menu.list('root').length, 0);
    assert.equal(host.registries.of('command').has('menu'), true);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
