import assert from 'node:assert/strict';
import test from 'node:test';
import help from '../src/plugins/help/index.js';
import avatarLoader, { installAvatarBar } from '../src/plugins/avatar-loader/index.js';

function fakeElement(tag = 'div') {
  return {
    tag, children: [], childNodes: [], className: '', textContent: '', dataset: {},
    classList: { toggle() {}, add() {}, remove() {} },
    append(...nodes) { for (const n of nodes) { const list = n.tag === 'fragment' ? n.childNodes : [n]; this.children.push(...list); this.childNodes.push(...list); } },
    appendChild(node) { this.append(node); return node; },
    setAttribute() {}, addEventListener() {}, removeEventListener() {},
    remove() { this.removed = true; }
  };
}
function fakeDocument() {
  const byId = new Map();
  return {
    byId,
    getElementById: (id) => byId.get(id) ?? null,
    createElement: (tag) => fakeElement(tag),
    createDocumentFragment: () => fakeElement('fragment'),
    body: fakeElement('body')
  };
}

test('helpプラグインは中身とボタンを出し、外すと消える', () => {
  const prev = globalThis.document;
  globalThis.document = fakeDocument();
  try {
    const disposers = [];
    const buttons = [];
    let toggled = 0;
    const helpCard = fakeElement();
    const context = {
      t: (key) => key,
      ui: { frame: { helpCard, toggleHelp: () => toggled++,
        addButton: (spec) => { const b = { ...spec, remove() { this.removed = true; } }; buttons.push(b); return b; } } },
      onDispose: (fn) => disposers.push(fn)
    };
    const api = help().setup(context);
    assert.ok(helpCard.children.length >= 3);
    assert.equal(buttons[0].id, 'btn-help');
    buttons[0].onClick();
    assert.equal(toggled, 1);
    assert.equal(api.button, buttons[0]);
    disposers.forEach((fn) => fn());
    assert.equal(buttons[0].removed, true);
    assert.ok(helpCard.children.every((node) => node.removed));
    assert.throws(() => help({ nope: 1 }), /不明なオプション/);
  } finally {
    if (prev === undefined) delete globalThis.document; else globalThis.document = prev;
  }
});

test('avatar-loaderプラグインは読込一式を出し、外すと消える', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = fakeDocument();
  const listeners = {};
  globalThis.window = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    removeEventListener: (type) => { delete listeners[type]; }
  };
  try {
    const disposers = [];
    const buttons = [];
    let picked = 0;
    const toolbar = fakeElement();
    const player = { avatar: {
      name: '凪', pickFiles: () => picked++, loadFiles() {}, reset() {}, cycleClothTexture() {}
    } };
    const context = {
      t: (key) => key, player,
      hooks: { on: () => () => {} },
      ui: { frame: { toolbar,
        addButton: (spec) => { const b = { ...spec, ...fakeElement('button') }; buttons.push(b); return b; } } },
      onDispose: (fn) => disposers.push(fn)
    };
    const api = avatarLoader().setup(context);
    assert.deepEqual(buttons.map((b) => b.id),
      ['btn-load-avatar', 'btn-load-avatar-folder', 'btn-cloth', 'btn-reset-avatar']);
    buttons[0].onClick();
    assert.equal(picked, 1);
    assert.equal(api.elements.name.textContent, '凪');
    assert.ok(listeners.drop);
    disposers.forEach((fn) => fn());
    assert.ok(buttons.every((b) => b.removed));
    assert.equal(listeners.drop, undefined);
    const bare = { ...context, player: undefined };
    assert.throws(() => avatarLoader().setup(bare), /createPlayer の後/);
    assert.throws(() => avatarLoader({ nope: 1 }), /不明なオプション/);
    assert.throws(() => avatarLoader({ drop: 'yes' }), /true か false/);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test('旧入口 installAvatarBar は壊れず、既に入っていればそれを返す', () => {
  const player = { avatar: { pickFiles() {} } };
  const existing = { elements: {} };
  let used = 0;
  const app = { host: {
    plugins: new Map([['avatar-loader', existing]]),
    use() { used++; }
  } };
  assert.equal(installAvatarBar(app, player), existing);
  assert.equal(used, 0);
  // 無ければ avatar-loader を登録する
  const app2 = { host: {
    plugins: new Map(),
    use(plugin) { used++; this.plugins.set(plugin.id, { elements: {} }); }
  } };
  assert.ok(installAvatarBar(app2, player).elements);
  assert.equal(used, 1);
  assert.throws(() => installAvatarBar(null, player), /app を渡して/);
  assert.throws(() => installAvatarBar(app, null), /createPlayer の戻り値/);
});
