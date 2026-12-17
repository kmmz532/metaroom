import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDialog } from '../src/ui/dialog.js';

// ブラウザーと同じく、close イベントを後から送る dialog 要素の代わり
function fakeElement() {
  const target = new EventTarget();
  return Object.assign(target, {
    dataset: {},
    open: false,
    attributes: new Map(),
    setAttribute(name, value) { this.attributes.set(name, value); },
    append(...children) { this.children = children; },
    replaceChildren() {},
    showModal() {
      this.open = true;
    },
    close() {
      if (!this.open) return;
      this.open = false;
      setTimeout(() => this.dispatchEvent(new Event('close')));
    }
  });
}

test('閉じてすぐ別のダイアログを開いても、前の close で新しい方を閉じた扱いにしない', async () => {
  const original = globalThis.document;
  globalThis.document = { createElement: fakeElement };
  try {
    const dialog = createDialog({ parent: { appendChild() {} } });
    const closed = [];
    dialog.openDialog('a', 'A', {});
    dialog.onDialogClose(() => closed.push('a'));
    dialog.closeDialog();
    dialog.openDialog('b', 'B', {});
    dialog.onDialogClose(() => closed.push('b'));
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(closed, ['a']);
    assert.equal(dialog.isDialogOpen('b'), true);
    // Esc などで要素が直接閉じたときも呼ぶ
    dialog.element.close();
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(closed, ['a', 'b']);
  } finally {
    globalThis.document = original;
  }
});

test('dialog opens with a non-editable heading as its autofocus target', () => {
  const original = globalThis.document;
  globalThis.document = { createElement: fakeElement };
  try {
    const dialog = createDialog({ parent: { appendChild() {} } });
    dialog.openDialog('form', 'Form', {});
    const heading = dialog.element.children[0];
    assert.equal(heading.tabIndex, -1);
    assert.equal(heading.attributes.has('autofocus'), true);
  } finally {
    globalThis.document = original;
  }
});
