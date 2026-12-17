import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFrame } from '../src/ui/frame.js';

test('top-bar suppression persists across mouse events until every owner releases it', () => {
  const events = new Map();
  const node = () => {
    const classes = new Set();
    return {
      append() {}, prepend() {}, setAttribute() {}, matches() { return false; },
      classList: { toggle(name, force) { if (force) classes.add(name); else classes.delete(name); }, contains: name => classes.has(name) }
    };
  };
  const previousDocument = globalThis.document, previousWindow = globalThis.window;
  const body = node();
  globalThis.document = { body, createElement: node };
  globalThis.window = { addEventListener(name, callback) { events.set(name, callback); } };
  try {
    const frame = createFrame();
    const hover = () => events.get('pointermove')({ pointerType: 'mouse', clientY: 0 });
    hover();
    assert.equal(body.classList.contains('top-bar-visible'), true);
    const releaseA = frame.suppressTopBar();
    const releaseB = frame.suppressTopBar();
    assert.equal(frame.topBar.hidden, true);
    hover();
    assert.equal(body.classList.contains('top-bar-visible'), false);
    releaseA(); releaseA();
    assert.equal(frame.topBar.hidden, true);
    releaseB();
    assert.equal(frame.topBar.hidden, false);
    hover();
    assert.equal(body.classList.contains('top-bar-visible'), true);
  } finally {
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});
