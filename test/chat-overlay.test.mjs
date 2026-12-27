import assert from 'node:assert/strict';
import test from 'node:test';
import { createChatOverlay } from '../src/plugins/chat/chat-overlay.js';

// 最小のDOMスタブ。入力欄の hidden の切り替えだけを確かめる
class StubElement {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.classList = {
      values: new Set(),
      add: (name) => this.classList.values.add(name),
      remove: (name) => this.classList.values.delete(name),
      contains: (name) => this.classList.values.has(name)
    };
  }
  setAttribute() {}
  addEventListener(type, handler) {
    this.handlers ??= {};
    this.handlers[type] = handler;
  }
  setSelectionRange() {}
  append(...nodes) {
    this.children.push(...nodes);
  }
  replaceChildren() {
    this.children = [];
  }
  focus() {}
  blur() {}
  remove() {}
}

test('chat input stays hidden without CSS until opened', () => {
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement: (tag) => new StubElement(tag),
    createTextNode: (text) => ({ textContent: text })
  };
  try {
    const parent = new StubElement('body');
    const overlay = createChatOverlay({
      config: { maxLength: 100, maxLines: 10, visibleMs: 1000, fadeMs: 100 },
      t: (key) => key,
      parent
    });
    const root = parent.children[0];
    const form = root.children.find((node) => node.tagName === 'form');
    // CSSが古いキャッシュや未読込でも素の入力欄が出ない
    assert.equal(form.hidden, true);
    overlay.open({ immediate: true });
    assert.equal(form.hidden, false);
    assert.equal(root.classList.contains('is-open'), true);
    overlay.close();
    assert.equal(form.hidden, true);
    assert.equal(root.classList.contains('is-open'), false);
  } finally {
    globalThis.document = previousDocument;
  }
});

test('上下キーで送信した発言の履歴を呼び出し、下書きに戻る', () => {
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement: (tag) => new StubElement(tag),
    createTextNode: (text) => ({ textContent: text })
  };
  try {
    const parent = new StubElement('body');
    const overlay = createChatOverlay({
      config: { maxLength: 100, maxLines: 10, visibleMs: 1000, fadeMs: 100 },
      t: (key) => key,
      parent
    });
    const form = parent.children[0].children.find((node) => node.tagName === 'form');
    const input = form.children.find((node) => node.tagName === 'input');
    const press = (key) => input.handlers.keydown({ key, preventDefault() {}, stopPropagation() {} });
    const send = (text) => {
      overlay.open({ immediate: true });
      input.value = text;
      form.handlers.submit({ preventDefault() {} });
    };
    send('one');
    send('two');
    overlay.open({ immediate: true });
    input.value = 'draft';
    const seen = ['ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowDown'].map((key) => {
      press(key);
      return input.value;
    });
    assert.deepEqual(seen, ['two', 'one', 'one', 'two', 'draft', 'draft']);
  } finally {
    globalThis.document = previousDocument;
  }
});

test('候補は上下キーで選び、Enter と Tab で入力欄に入れる', () => {
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement: (tag) => new StubElement(tag),
    createTextNode: (text) => ({ textContent: text })
  };
  try {
    const parent = new StubElement('body');
    const sent = [];
    const overlay = createChatOverlay({
      config: { maxLength: 100, maxLines: 10, visibleMs: 1000, fadeMs: 100 },
      t: (key) => key,
      parent,
      onSend: (text) => sent.push(text),
      suggestions: (text) => ['/aa', '/ab', '/ac'].filter((c) => c.startsWith(text)).map((completion) => ({ completion }))
    });
    const form = parent.children[0].children.find((node) => node.tagName === 'form');
    const input = form.children.find((node) => node.tagName === 'input');
    const press = (key) => input.handlers.keydown({ key, preventDefault() {}, stopPropagation() {} });
    overlay.open({ immediate: true, text: '/' });
    press('ArrowDown');
    press('Enter');
    assert.equal(input.value, '/ab');
    overlay.close();
    overlay.open({ immediate: true, text: '/' });
    const seen = ['Tab', 'Tab', 'Tab', 'Tab'].map(() => {
      press('Tab');
      return input.value;
    });
    assert.deepEqual(seen, ['/aa', '/ab', '/ac', '/aa']);
    assert.deepEqual(sent, []);
  } finally {
    globalThis.document = previousDocument;
  }
});
