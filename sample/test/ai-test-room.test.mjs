import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { AI_TEST_AREA, AI_TEST_BOUNDS, installAiTestRoom } from '../rooms/ai-test-room/index.js';

const language = (name) => JSON.parse(readFileSync(new URL(`../lang/${name}.json`, import.meta.url)));
const context2d = () => new Proxy({}, {
  get: (_, key) => (key === 'createRadialGradient' || key === 'createLinearGradient' ? () => ({ addColorStop() {} })
    : key === 'getImageData' || key === 'createImageData' ? () => ({ data: new Uint8ClampedArray(512 * 512 * 4) }) : () => {}),
  set: () => true
});

test('every exhibit can be operated and has its text in both languages', () => {
  const old = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: context2d }) };
  try {
    const exhibits = new Map(), frames = [], keys = new Set();
    let area = AI_TEST_AREA;
    const plugins = {
      portal: { area: () => area, add() {} },
      'portal-gate': { create: () => new THREE.Group() }
    };
    installAiTestRoom({
      scene: new THREE.Scene(), t: (key) => { keys.add(key); return key; },
      hooks: { on: (name, run) => { if (name === 'frame') frames.push(run); } },
      host: { plugins: { get: (id) => plugins[id] }, registries: { register: (kind, id, entry) => { if (kind === 'interactable') exhibits.set(id, entry); } } }
    }, new THREE.Group());
    assert.ok(exhibits.size >= 20);
    for (const [id, { action }] of exhibits) {
      for (let i = 0; i < 6; i++) {
        const { target, name, verb, run } = action();
        assert.ok(name && verb, id);
        assert.ok(target.x > AI_TEST_BOUNDS.minX && target.x < AI_TEST_BOUNDS.maxX && target.z > AI_TEST_BOUNDS.minZ && target.z < AI_TEST_BOUNDS.maxZ, id);
        run();
        for (let j = 0; j < 30; j++) for (const frame of frames) frame(0.1);
      }
    }
    for (const name of ['ja_jp', 'en_us']) {
      const texts = language(name);
      assert.deepEqual([...keys].filter((key) => !texts[key]), [], name);
    }
    area = 'garden';
    assert.ok([...exhibits.values()].every(({ action }) => action() === null));
  } finally { globalThis.document = old; }
});
