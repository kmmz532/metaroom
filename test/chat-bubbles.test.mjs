import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createChatBubbles } from '../src/plugins/chat/chat-bubbles.js';

const element = () => {
  const node = {
    children: [], hidden: false, textContent: '', style: {}, classList: { remove() {}, toggle() {} },
    append(...nodes) { node.children.push(...nodes); }, replaceChildren() { node.children = []; }, remove() {}
  };
  return node;
};

test('chat bubbles keep rendering only while a message is shown', (t) => {
  const previous = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = { createElement: element };
  globalThis.window = { innerWidth: 100, innerHeight: 100 };
  t.after(() => { globalThis.document = previous; globalThis.window = previousWindow; });
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  let changes = 0;
  const bubbles = createChatBubbles({
    parent: element(), renderMessage() {}, onChange: () => changes++,
    config: { baseMs: 100, perCharMs: 0, maxMs: 100, fadeMs: 10, minDistance: 0, maxDistance: 10 }
  });
  const camera = new THREE.PerspectiveCamera();
  const at = (target) => target.set(0, 0, -2);

  // 名前だけの表示は、描き続ける理由にならない
  bubbles.setName('a', '名前', at);
  bubbles.setName('a', '名前', at);
  assert.equal(changes, 1);
  assert.equal(bubbles.speaking(), false);

  bubbles.show('a', '発言', at);
  assert.equal(changes, 2);
  bubbles.update(camera);
  assert.equal(bubbles.speaking(), true);
  // 表示時間を過ぎたら、消すための1フレームを描いてから止まる
  now = 101;
  assert.equal(bubbles.speaking(), true);
  bubbles.update(camera);
  assert.equal(bubbles.speaking(), false);
});
