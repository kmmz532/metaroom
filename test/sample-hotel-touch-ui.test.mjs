import assert from 'node:assert/strict';
import test from 'node:test';
import { registerSlotKeys } from '../sample/plugins/night-hotel/api/inventory-slots.js';
import { createHotelTouchUi } from '../sample/plugins/night-hotel/api/touch-ui.js';

function makeNode() {
  return {
    children: [], listeners: new Map(), attributes: {}, dataset: {},
    append(...nodes) { this.children.push(...nodes); },
    addEventListener(type, listener) { this.listeners.set(type, listener); },
    setAttribute(name, value) { this.attributes[name] = value; },
    toggleAttribute(name, enabled) { if (enabled) this.attributes[name] = ''; else delete this.attributes[name]; },
    hasAttribute(name) { return Object.hasOwn(this.attributes, name); },
    click() { this.listeners.get('click')?.(); }
  };
}

test('Night Hotel and Which Shoji touch controls use the plugin input API', () => {
  const oldDocument = globalThis.document;
  globalThis.document = { createElement: makeNode };
  try {
    const commands = [];
    const app = {
      ui: { modal: { isOpen: () => false } },
      input: { controls: { run: (id) => { commands.push(id); return true; } } }
    };
    const hooks = { applyFilters: (_name, allowed) => allowed };
    const player = {
      view: { state: { mode: 1 } },
      movement: { isProne: () => false, state: { deepCrouchBlend: 0 } }
    };
    const hud = makeNode();
    createHotelTouchUi({ hud, app, hooks, player, t: (key) => key });
    const panel = hud.children[0];
    panel.children[0].click();
    panel.children[1].click();
    assert.deepEqual(commands, ['menu', 'cycleView']);
  } finally {
    globalThis.document = oldDocument;
  }
});

test('Night Hotel and Which Shoji inventory shortcuts use plugin UI APIs', () => {
  let guard;
  const pressed = [];
  let modal = false, menu = false, dialog = false;
  registerSlotKeys({
    hooks: { guard: (_name, run) => { guard = run; } },
    app: {
      ui: {
        modal: { isOpen: () => modal },
        dialog: { isDialogOpen: () => dialog }
      },
      menu: { state: { get open() { return menu; } } }
    },
    enabled: () => true,
    press: (index) => pressed.push(index)
  });
  const key = (code) => guard({
    code, target: { closest: () => null }, preventDefault() {}
  });
  assert.equal(key('Digit2'), false);
  modal = true; assert.equal(key('Digit3'), true); modal = false;
  menu = true; assert.equal(key('Digit3'), true); menu = false;
  dialog = true; assert.equal(key('Digit3'), true); dialog = false;
  assert.deepEqual(pressed, [1]);
});
