import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPointerHover } from '../src/player/pointer-hover.js';

const classes = () => {
  const set = new Set();
  return { has: (name) => set.has(name), remove: (name) => set.delete(name),
    toggle: (name, on) => { if (on) set.add(name); else set.delete(name); } };
};

test('照準は3人称でも押せる物を狙う間に出て、マウスでは指のカーソルになる', () => {
  const previous = globalThis.document;
  globalThis.document = {};
  try {
    const now = { locked: true, first: false, enabled: true, result: false };
    const calls = [];
    const fire = {};
    const canvas = { classList: classes(), getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 }) };
    const crosshair = { classList: classes(), style: { display: 'none' }, remove() {} };
    const hover = createPointerHover({
      canvas, crosshair, body: {}, listen: (_target, type, run) => { fire[type] = run; },
      hooks: { applyFilters: (_name, state, at) => { calls.push(at && { ...at }); return at ? now.result : state; } },
      locked: () => now.locked, firstPerson: () => now.first, enabled: () => now.enabled
    });
    const shown = () => { hover.update(); return [crosshair.style.display, crosshair.classList.has('press'), canvas.classList.has('pointer-press')]; };
    assert.deepEqual(shown(), ['none', false, false]);
    now.result = 'aim';
    assert.deepEqual(shown(), ['block', false, false]);
    now.result = 'press';
    assert.deepEqual(shown(), ['block', true, true]);
    assert.deepEqual(calls.at(-1), { x: 0, y: 0 });
    now.enabled = false;
    assert.deepEqual(shown(), ['none', false, false]);
    assert.equal(calls.at(-1), null, '狙えなくなったことを1回伝える');
    const count = calls.length;
    hover.update();
    assert.equal(calls.length, count);

    Object.assign(now, { enabled: true, locked: false });
    fire.pointermove({ pointerType: 'mouse', target: canvas, clientX: 150, clientY: 25 });
    assert.deepEqual(shown(), ['none', false, true]);
    assert.deepEqual(calls.at(-1), { x: 0.5, y: 0.5 });
    fire.pointermove({ pointerType: 'touch', target: canvas, clientX: 150, clientY: 25 });
    assert.deepEqual(shown(), ['none', false, false]);
    hover.dispose();
  } finally { globalThis.document = previous; }
});
