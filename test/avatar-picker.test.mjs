import assert from 'node:assert/strict';
import { test } from 'node:test';
import avatarPicker, { lang } from '../src/plugins/avatar-picker/index.js';

class FakeElement extends EventTarget {
  children = [];
  style = {};
  dataset = {};
  attributes = {};
  setAttribute(name, value) { this.attributes[name] = value; }
  append(...nodes) { this.children.push(...nodes); }
  prepend(...nodes) { this.children.unshift(...nodes); }
  getBoundingClientRect() { return { left: 700, right: 1000, top: 0, bottom: 600, width: 300 }; }
  click() { this.dispatchEvent(new Event('click')); }
}
const all = (root) => [root, ...root.children.filter((node) => node instanceof FakeElement).flatMap(all)];
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

function setup(t, { needed = true, ids = ['a', 'b', 'c'], options } = {}) {
  const before = { document: globalThis.document, window: globalThis.window };
  globalThis.document = { createElement: () => new FakeElement() };
  globalThis.window = Object.assign(new EventTarget(), { innerWidth: 1000, innerHeight: 600 });
  globalThis.cancelAnimationFrame ??= () => {};
  t.after(() => Object.assign(globalThis, before));

  const listeners = new Map();
  let blocked = false;
  let current = null;
  let closers = [];
  const dialog = {
    element: new FakeElement(),
    openDialog(kind, title, body, confirm, { closeLabel }) {
      if (blocked || current) return false;
      current = { kind, title, body, closeLabel };
      return true;
    },
    onDialogClose: (fn) => closers.push(fn),
    closeDialog() {
      current = null;
      const list = closers;
      closers = [];
      for (const fn of list) fn();
    }
  };
  const chosen = [];
  const avatar = {
    defaultIds: ids, defaultName: (id) => id.toUpperCase(), choice: 'a', modelId: 'a', isLoading: () => false,
    needsChoice: Promise.resolve(needed),
    async choose(id) {
      chosen.push(id);
      this.choice = this.modelId = id;
      return id !== 'c';
    }
  };
  const noop = () => {};
  const view = { state: { mode: 'second', yaw: 0, pitch: 0 }, setMode: noop, setBodyFrame: noop, focusBody: noop };
  const items = [];
  const api = avatarPicker(options).setup({
    t: (key) => key, player: { avatar, view }, ui: { dialog }, menu: { add: (_, item) => items.push(item) },
    hooks: { on: (name, fn) => listeners.set(name, fn), emit: noop }
  });
  return {
    api, dialog, avatar, chosen, item: () => items[0](), current: () => current,
    block: (value) => { blocked = value; }, emit: (name) => listeners.get(name)(),
    button: (label) => all(current.body).find((node) => node.type === 'button' && node.textContent === label),
    status: () => all(current.body).find((node) => node.attributes.role === 'status').textContent
  };
}

test('初めて訪れたときに開き、選び直さずに閉じても選択を保存する', async (t) => {
  const picker = setup(t);
  await tick();
  assert.equal(picker.current().closeLabel, 'avatarPicker.start');
  picker.dialog.closeDialog();
  assert.deepEqual(picker.chosen, ['a']);
});

test('選んだアバターをすぐに表示し、読み込めなければ知らせる', async (t) => {
  const picker = setup(t);
  await tick();
  picker.button('B').click();
  assert.equal(picker.status(), 'avatarPicker.loading');
  await tick();
  assert.equal(picker.status(), '');
  assert.equal(picker.button('B').attributes['aria-pressed'], 'true');
  picker.button('C').click();
  await tick();
  assert.equal(picker.status(), 'avatarPicker.failed');
  assert.deepEqual(picker.chosen, ['b', 'c']);
});

test('選択済み・auto: false・選択肢が1つのときは自動で開かない', async (t) => {
  for (const options of [{ needed: false }, { options: { auto: false } }, { ids: ['a'] }, { options: { ids: ['b'] } }]) {
    const picker = setup(t, options);
    await tick();
    assert.equal(picker.current(), null);
  }
});

test('ほかの画面が開いている間は待ち、閉じた後に開く', async (t) => {
  const picker = setup(t);
  picker.block(true);
  await tick();
  assert.equal(picker.current(), null);
  picker.block(false);
  picker.emit('dialog:close');
  await tick();
  assert.ok(picker.current());
});

test('skip は自動で開くのをやめ、今のアバターを選んだものとする', async (t) => {
  const picker = setup(t);
  picker.api.skip();
  await tick();
  assert.equal(picker.current(), null);
  assert.deepEqual(picker.chosen, ['a']);
});

test('メニューから開き直したときは、閉じても選び直さない', async (t) => {
  const picker = setup(t, { needed: false });
  assert.equal(picker.item().visible(), true);
  picker.item().run();
  assert.equal(picker.current().closeLabel, null);
  picker.dialog.closeDialog();
  assert.deepEqual(picker.chosen, []);
});

test('文言の項目が日本語と英語で揃っている', () => {
  assert.deepEqual(Object.keys(lang.ja_jp).sort(), Object.keys(lang.en_us).sort());
});
