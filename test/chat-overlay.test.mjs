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
  addEventListener() {}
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
