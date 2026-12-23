import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFrame } from '../src/ui/frame.js';

test('empty view bar is not rendered as a dot in the bottom-right corner', async () => {
  const css = await readFile(new URL('../src/ui/style.css', import.meta.url), 'utf8');
  assert.match(css, /#view-bar:empty\s*\{\s*display:\s*none;\s*\}/);
});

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
  globalThis.document = { body, createElement: node, addEventListener() {} };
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
    document: { body, createElement: node, addEventListener() {} },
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

test('desktop hover works in capture phase and after pointer lock is released', () => {
  const events = new Map(), docEvents = new Map(), options = new Map();
  const node = () => {
    const classes = new Set();
    return {
      append() {}, prepend() {}, addEventListener() {}, setAttribute() {}, matches() { return false; },
      style: { setProperty() {} }, getBoundingClientRect: () => ({ bottom: 58 }),
      classList: { toggle(name, force) { if (force) classes.add(name); else classes.delete(name); }, contains: name => classes.has(name) }
    };
  };
  const names = ['document', 'window', 'ResizeObserver', 'matchMedia'];
  const previous = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  const body = node();
  Object.assign(globalThis, {
    document: { body, createElement: node, pointerLockElement: null, addEventListener: (name, callback) => docEvents.set(name, callback) },
    window: { addEventListener(name, callback, opts) { events.set(name, callback); options.set(name, opts); } },
    ResizeObserver: class { observe() {} },
    matchMedia: () => ({ matches: false }) // hybrid device: the primary pointer is touch
  });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const frame = createFrame();
    const shown = () => body.classList.contains('top-bar-visible');
    const mouse = (clientY, type = 'pointermove', extra = {}) => events.get(type)({ pointerType: 'mouse', clientY, ...extra });
    const lock = value => { document.pointerLockElement = value; docEvents.get('pointerlockchange')(); };
    assert.equal(options.get('pointermove').capture, true);
    assert.equal(options.get('pointerover').capture, true);
    // Switching to a mouse cancels an existing touch timeout.
    mock.timers.tick(3000);
    mouse(2, 'pointerover');
    mock.timers.tick(2000);
    assert.ok(shown());
    mouse(80, 'pointermove', { composedPath: () => [frame.topBar] });
    assert.ok(shown());
    mouse(300);
    assert.ok(!shown());
    lock({}); mouse(0);
    assert.ok(!shown(), 'locked coordinates cannot reveal a toolbar');
    lock(null);
    assert.ok(shown(), 'Escape makes the toolbar immediately accessible');
    mock.timers.tick(4000);
    assert.ok(!shown());
    mouse(5);
    assert.ok(shown());
    events.get('pointerout')({ pointerType: 'mouse', relatedTarget: null });
    assert.ok(!shown());
    frame.setTopBarMode('hidden');
    lock({}); lock(null); mouse(0);
    assert.ok(!shown());
    frame.setTopBarMode('auto');
    const release = frame.suppressTopBar();
    lock({}); lock(null); mouse(0);
    assert.ok(!shown());
    release(); mouse(0);
    assert.ok(shown());
  } finally {
    mock.timers.reset();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
});
