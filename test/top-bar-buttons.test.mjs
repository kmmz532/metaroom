import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFrame } from '../src/ui/frame.js';
import { createHooks } from '../src/plugins.js';

// frame が使う範囲だけの最小DOM
function detach(child) {
  const index = child.parentNode?.children.indexOf(child) ?? -1;
  if (index >= 0) child.parentNode.children.splice(index, 1);
  child.parentNode = null;
}

function fakeElement(tag) {
  const classes = new Set();
  const listeners = new Map();
  const node = {
    tag,
    children: [],
    parentNode: null,
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    textContent: '',
    // 実DOMの append/prepend は要素の remove() メソッドを呼ばない
    append(...nodes) {
      for (const child of nodes) {
        if (typeof child === 'string') continue;
        detach(child);
        child.parentNode = node;
        node.children.push(child);
      }
    },
    prepend(...nodes) {
      for (const child of [...nodes].reverse()) {
        if (typeof child === 'string') continue;
        detach(child);
        child.parentNode = node;
        node.children.unshift(child);
      }
    },
    remove() {
      const index = node.parentNode?.children.indexOf(node) ?? -1;
      if (index >= 0) node.parentNode.children.splice(index, 1);
      node.parentNode = null;
    },
    setAttribute() {},
    matches: () => false,
    getBoundingClientRect: () => ({ bottom: 58 }),
    addEventListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
    },
    removeEventListener(name, fn) {
      listeners.get(name)?.delete(fn);
    },
    click() {
      for (const fn of [...(listeners.get('click') ?? [])]) fn();
    },
    classList: {
      toggle(name, force) {
        const on = force ?? !classes.has(name);
        if (on) classes.add(name);
        else classes.delete(name);
        return on;
      },
      contains: (name) => classes.has(name),
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name)
    }
  };
  Object.defineProperty(node, 'className', {
    get: () => [...classes].join(' '),
    set: (value) => {
      classes.clear();
      for (const name of String(value).split(/\s+/).filter(Boolean)) classes.add(name);
    }
  });
  return node;
}

function withFrame(fn) {
  const names = ['document', 'window', 'ResizeObserver', 'matchMedia'];
  const previous = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  const body = fakeElement('body');
  Object.assign(globalThis, {
    document: { body, createElement: fakeElement, addEventListener() {}, removeEventListener() {}, pointerLockElement: null },
    window: { addEventListener() {}, removeEventListener() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    matchMedia: () => ({ matches: true })
  });
  try {
    const hooks = createHooks();
    const frame = createFrame({ title: 'room', hooks });
    return fn(frame, hooks);
  } finally {
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
}

const ids = (area) => area.children.filter((node) => node.tag === 'button').map((node) => node.id);
const labelOf = (button) => button.children.find((node) => node.tag === 'span' && !node.className)?.textContent;

test('top-bar:buttons で消す・書き換える・足す・並べ替える', () => {
  withFrame((frame, hooks) => {
    const clicks = [];
    const load = frame.addButton({ area: 'toolbar', id: 'btn-load', label: '読込', onClick: () => clicks.push('load') });
    frame.addButton({ area: 'toolbar', id: 'btn-cloth', label: '衣装' });
    const settings = frame.addButton({ area: 'toolbarEnd', id: 'btn-settings', icon: 'gear', label: '設定' });
    assert.deepEqual(ids(frame.toolbar), ['btn-load', 'btn-cloth']);
    assert.deepEqual(ids(frame.toolbarEnd), ['btn-settings']);

    const off = hooks.filter('top-bar:buttons', (buttons) => [
      ...buttons
        .filter((button) => button.id !== 'btn-cloth')
        .map((button) => (button.id === 'btn-load'
          ? { ...button, label: '開く', icon: 'folder-open', onClick: () => clicks.push('open') }
          : button)),
      { area: 'toolbar', id: 'btn-extra', label: '追加', onClick: () => clicks.push('extra') }
    ]);
    // 要素は作り直さず、宣言の差分だけ当てる
    assert.deepEqual(ids(frame.toolbar), ['btn-load', 'btn-extra']);
    assert.equal(frame.toolbar.children.find((node) => node.id === 'btn-load'), load);
    assert.equal(labelOf(load), '開く');
    assert.equal(load.children[0].className, 'icon fa-solid fa-folder-open');
    load.click();
    frame.toolbar.children.find((node) => node.id === 'btn-extra').click();
    assert.deepEqual(clicks, ['open', 'extra']);
    assert.equal(frame.toolbarEnd.children.find((node) => node.id === 'btn-settings'), settings);

    // フックを外せば元の並びに戻り、足したボタンは消える
    off();
    assert.deepEqual(ids(frame.toolbar), ['btn-load', 'btn-cloth']);
    assert.equal(labelOf(load), '読込');
    load.click();
    assert.deepEqual(clicks, ['open', 'extra', 'load']);
  });
});

test('持ち主が remove() したボタンは復活せず、hidden の切り替えも壊れない', () => {
  withFrame((frame, hooks) => {
    const cloth = frame.addButton({ area: 'toolbar', id: 'btn-cloth', className: 'btn hidden', label: '衣装' });
    const reset = frame.addButton({ area: 'toolbar', id: 'btn-reset', label: '戻す' });
    cloth.classList.toggle('hidden', false);
    // 別のボタンを足して描き直しても、持ち主の表示切り替えは残る
    frame.addButton({ area: 'toolbarEnd', id: 'btn-help', label: '操作' });
    assert.equal(cloth.classList.contains('hidden'), false);

    reset.remove();
    const off = hooks.filter('top-bar:buttons', (buttons) => buttons);
    assert.deepEqual(ids(frame.toolbar), ['btn-cloth']);
    off();
    assert.deepEqual(ids(frame.toolbar), ['btn-cloth']);
  });
});

test('top-bar:buttons の不正な戻り値は理由付きエラーで、表示も登録も壊れない', () => {
  withFrame((frame, hooks) => {
    frame.addButton({ area: 'toolbar', id: 'btn-load', label: '読込' });
    assert.throws(() => hooks.filter('top-bar:buttons', () => null), /配列を返す/);
    assert.throws(
      () => hooks.filter('top-bar:buttons', (buttons) => [...buttons, { id: 'btn-load' }]),
      /重複/
    );
    assert.throws(
      () => hooks.filter('top-bar:buttons', (buttons) => [...buttons, { label: 'idなし' }]),
      /id が必要/
    );
    assert.throws(
      () => hooks.filter('top-bar:buttons', (buttons) => buttons.map((b) => ({ ...b, area: 'view' }))),
      /toolbar か toolbarEnd/
    );
    // 不正なフックは登録されず、後から足したボタンも普通に出る
    assert.deepEqual(ids(frame.toolbar), ['btn-load']);
    frame.addButton({ area: 'toolbar', id: 'btn-cloth', label: '衣装' });
    assert.deepEqual(ids(frame.toolbar), ['btn-load', 'btn-cloth']);
  });
});

test('右下のボタンは top-bar:buttons の対象外', () => {
  withFrame((frame, hooks) => {
    frame.addButton({ area: 'view', id: 'btn-view', label: '視点' });
    const off = hooks.filter('top-bar:buttons', () => []);
    assert.deepEqual(ids(frame.viewBar), ['btn-view']);
    off();
  });
});
