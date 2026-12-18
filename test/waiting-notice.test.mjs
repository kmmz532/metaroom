import assert from 'node:assert/strict';
import test from 'node:test';
import { createWaitingNotice } from '../src/ui/waiting-notice.js';

test('appears only for longer waits and does not flicker', (t) => {
  const node = () => ({ style: {}, append() {}, setAttribute() {} });
  const previous = globalThis.document;
  globalThis.document = { createElement: node };
  t.after(() => {
    globalThis.document = previous;
  });
  let time = 0;
  const added = [];
  const notice = createWaitingNotice({ label: 'Loading', parent: { append: (el) => added.push(el) }, now: () => time });
  const at = (ms, waiting) => {
    time = ms;
    notice.update(waiting);
    return notice.visible();
  };
  assert.equal(at(0, true), false);
  assert.equal(at(200, true), false);
  assert.equal(at(210, false), false);
  assert.equal(at(300, true), false);
  assert.equal(at(500, true), false);
  assert.equal(added.length, 0);
  assert.equal(at(560, true), true);
  assert.equal(at(700, false), true);
  assert.equal(at(960, false), false);
  assert.equal(added[0].style.display, 'none');
  at(1000, true);
  assert.equal(at(1300, true), true);
  assert.equal(added.length, 1);
});
