import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindPlayerInput, ensureViewButton } from '../src/player/player-input.js';

const element = (id) => {
  const listeners = new Map();
  return {
    id,
    textContent: '',
    removed: false,
    listeners,
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name) => listeners.delete(name),
    remove() { this.removed = true; }
  };
};

function withDocument(elements, run) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousAdd = globalThis.addEventListener, previousRemove = globalThis.removeEventListener;
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  globalThis.document = {
    body: { classList: { contains: () => false } },
    hidden: false,
    pointerLockElement: null,
    getElementById: (id) => elements.get(id) ?? null,
    addEventListener() {},
    removeEventListener() {}
  };
  try { return run(); } finally {
    globalThis.addEventListener = previousAdd;
    globalThis.removeEventListener = previousRemove;
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  }
}

test('ensureViewButton adds a view-area button only when the element is missing', () => {
  withDocument(new Map(), () => {
    const added = [];
    const frame = { addButton: (options) => { added.push(options); return element(options.id); } };
    const made = ensureViewButton(frame, 'btn-view');
    assert.equal(made.created, true);
    assert.deepEqual(added, [{ area: 'view', id: 'btn-view' }]);
    assert.deepEqual(ensureViewButton(frame, null), { element: null, created: false });
    assert.deepEqual(ensureViewButton(null, 'btn-view'), { element: null, created: false });
  });
  const existing = element('btn-view');
  withDocument(new Map([['btn-view', existing]]), () => {
    const frame = { addButton: () => { throw new Error('must not add'); } };
    assert.deepEqual(ensureViewButton(frame, 'btn-view'), { element: existing, created: false });
  });
});

test('bindPlayerInput populates the view bar, cycles on click, and removes its button on dispose', () => {
  withDocument(new Map(), () => {
    const added = [];
    let cycles = 0;
    const view = { state: { mode: 3 }, cycle: () => { cycles++; view.state.mode = 1; }, zoom() {} };
    const canvas = element('canvas');
    const input = bindPlayerInput({
      app: {
        t: (key, values) => values ? `${key}:${values.mode}` : key,
        hooks: { filter: () => () => {}, check: () => true, applyFilters: (name, value) => value, emit() {} },
        dialog: { isDialogOpen: () => false },
        controls: { bindings: {}, dispatch() {}, run() {} },
        menu: { state: { open: false }, back() {} },
        modal: { isOpen: () => false },
        frame: { addButton: (options) => { const button = element(options.id); added.push(button); return button; } }
      },
      renderer: { domElement: canvas },
      keyboard: { isTyping: () => false, isMovementKey: () => false, releaseKeys() {} },
      look: { hideCursor() {}, cancel() {}, prefersDrag: false },
      view,
      photo: { state: { active: false }, toggle() {} },
      sitting: { toggle() {} },
      movement: { canToggleProne: () => true }
    });
    assert.equal(added.length, 1);
    assert.equal(added[0].id, 'btn-view');
    assert.match(added[0].textContent, /view\.3$/);
    added[0].listeners.get('click')();
    assert.equal(cycles, 1);
    input.updateViewButton();
    assert.match(added[0].textContent, /view\.1$/);
    input.dispose();
    assert.equal(added[0].removed, true);
  });
});
