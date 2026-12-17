import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createFrame } from '../src/ui/frame.js';

test('top-bar suppression persists across mouse events until every owner releases it', () => {
  const events = new Map();
  const node = () => {
    const classes = new Set();
    return {
      append() {}, prepend() {}, addEventListener() {}, style: { setProperty() {} }, getBoundingClientRect: () => ({ bottom: 0 }), setAttribute() {}, matches() { return false; },
      classList: { toggle(name, force) { if (force) classes.add(name); else classes.delete(name); }, contains: name => classes.has(name) }
    };
  };
  globalThis.ResizeObserver = class { observe() {} };
  globalThis.matchMedia = () => ({ matches: true });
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
    const releaseHover=frame.suppressTopBar({allowHover:true});
    assert.equal(frame.topBar.hidden,false);
    assert.equal(frame.topBar.classList.contains('hover-only'),true);
    hover();assert.equal(body.classList.contains('top-bar-visible'),true);
    const releaseAll=frame.suppressTopBar();assert.equal(frame.topBar.hidden,true);
    releaseAll();assert.equal(frame.topBar.hidden,false);assert.equal(frame.topBar.classList.contains('hover-only'),true);
    releaseHover();assert.equal(frame.topBar.classList.contains('hover-only'),false);
  } finally {
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    delete globalThis.ResizeObserver; delete globalThis.matchMedia;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});

test('on touch screens the top bar hides by itself unless it is set to always', () => {
  const nodes = [];
  const node = (tag) => {
    const classes = new Set(), listeners = {}, styles = {};
    return Object.assign(nodes[nodes.push({}) - 1], {
      tag, listeners, styles,
      append() {}, prepend() {}, setAttribute() {}, matches: () => false,
      addEventListener: (name, callback) => { listeners[name] = callback; },
      style: { setProperty: (name, value) => { styles[name] = value; } },
      getBoundingClientRect: () => ({ bottom: 58 }),
      classList: { toggle(name, force) { if (force) classes.add(name); else classes.delete(name); }, contains: name => classes.has(name) }
    });
  };
  const names = ['document', 'window', 'ResizeObserver', 'matchMedia'];
  const previous = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  const body = node('body');
  Object.assign(globalThis, {
    document: { body, createElement: node },
    window: { addEventListener() {} },
    ResizeObserver: class { observe() {} },
    matchMedia: () => ({ matches: false })
  });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const frame = createFrame();
    const shown = () => body.classList.contains('top-bar-visible');
    assert.ok(shown());
    mock.timers.tick(3000);
    frame.topBar.listeners.pointerdown({ pointerType: 'touch' });
    mock.timers.tick(3000);
    assert.ok(shown());
    mock.timers.tick(1000);
    assert.ok(!shown());
    nodes.find(({ id }) => id === 'top-bar-handle').listeners.click();
    assert.ok(shown());
    mock.timers.tick(4000);
    assert.equal(body.styles['--top-bar-inset'], '0px');
    frame.setTopBarMode('always');
    assert.equal(body.classList.contains('top-bar-pinned'), true);
    assert.equal(body.styles['--top-bar-inset'], '58px');
    frame.setTopBarMode('hidden');
    nodes.find(({ id }) => id === 'top-bar-handle').listeners.click();
    assert.ok(!shown());
    assert.ok(body.classList.contains('top-bar-off'));
    assert.ok(!body.classList.contains('top-bar-pinned'));
    frame.setTopBarMode('always');
    const release = frame.suppressTopBar();
    assert.equal(body.classList.contains('top-bar-pinned'), false);
    release();
    assert.equal(body.classList.contains('top-bar-pinned'), true);
  } finally {
    mock.timers.reset();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
});
