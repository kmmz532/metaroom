import test from 'node:test';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import {
  createScreen, normalizeScreenContent, sanitizeHtmlNode, screenLayout
} from '../src/plugins/screen/surface.js';
import { createHologram } from '../src/plugins/hologram/index.js';

function withDocument(run) {
  const previous = globalThis.document;
  const ctx = new Proxy({}, {
    get: (target, key) => key === 'measureText'
      ? (text) => ({ width: String(text).length * 10 })
      : target[key] ?? (() => {}),
    set: (target, key, value) => { target[key] = value; return true; }
  });
  const node = () => ({
    width: 0, height: 0, style: {}, children: [],
    getContext: () => ctx,
    append(child) { this.children.push(child); },
    attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, remove() {}
  });
  globalThis.document = { createElement: node, body: node() };
  try { return run(); } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}

test('screen layout mixes video, html and text in sections', () => {
  const entries = screenLayout({ elements: [
    { type: 'text', text: '題', size: 'title' },
    { type: 'row', children: [
      { type: 'video', source: 'https://example.com/a.mp4', height: 0.4 },
      { type: 'column', children: [
        { type: 'button', label: 'A', onClick: () => {} },
        { type: 'html', url: 'https://example.com/', height: 0.2 }
      ]}
    ]}
  ]});
  assert.deepEqual(entries.map((e) => e.element.type), ['text', 'video', 'button', 'html']);
  const video = entries[1].rect;
  const button = entries[2].rect;
  assert.ok(button.x > video.x); // 区画分け: 動画の右にボタン列
  for (const { rect } of entries) {
    assert.ok(rect.x >= 0 && rect.x + rect.width <= 1);
    assert.ok(rect.y >= 0 && rect.y + rect.height <= 1);
  }
});

test('screen video/html declarations are validated with reasons', () => {
  assert.throws(() => normalizeScreenContent({ elements: [{ type: 'video' }] }), /source/);
  assert.throws(() => normalizeScreenContent({ elements: [
    { type: 'video', source: 'x', fit: 'fill' }] }), /fit/);
  assert.throws(() => normalizeScreenContent({ elements: [{ type: 'html' }] }), /exactly one of element, html or url/);
  assert.throws(() => normalizeScreenContent({ elements: [
    { type: 'html', url: 'http://example.com/' }] }), /https/);
  assert.throws(() => normalizeScreenContent({ elements: [
    { type: 'video', source: 'x', srcc: 1 }] }), /unknown.*srcc/);
});

test('screen surface: opacity/sides options, hologram is the floating variant', () => {
  withDocument(() => {
    const group = new THREE.Group();
    const screen = createScreen({ group, position: [0, 1.6, 0], opacity: 0.5, sides: 'front' });
    assert.equal(screen.opacity, 0.5);
    assert.equal(screen.panel.material.opacity, 0.5);
    assert.equal(screen.backPanel, null);
    assert.equal(screen.glow, null); // 素のスクリーンは発光・台座なし
    assert.equal(screen.floating, false);
    screen.setContent({ elements: [
      { type: 'video', source: { videoWidth: 16, videoHeight: 9, readyState: 2 }, height: 0.4 },
      { type: 'button', id: 'go', label: 'Go', onClick: () => {} }
    ]});
    assert.equal(screen.getContent().elements[0].type, 'video');
    // 動画はcanvas再描画でなくVideoTextureの別メッシュ
    assert.ok(screen.root.children.some((c) => c.material?.map?.isVideoTexture));
    screen.dispose();

    const hologram = createHologram({ group, position: [0, 1.6, 0] });
    assert.equal(hologram.opacity, 0.92);
    assert.ok(hologram.glow);
    assert.ok(hologram.backPanel); // 既定 sides: both
    assert.equal(hologram.floating, true); // 浮遊はホログラムの性質
    hologram.dispose();
    const still = createHologram({ group, position: [0, 1.6, 0], floating: false });
    assert.equal(still.floating, false);
    still.dispose();

    assert.throws(() => createScreen({ group, opacity: 2 }), /opacity/);
    assert.throws(() => createScreen({ group, opactiy: 0.5 }), /unknown.*opactiy/);
  });
});

test('screen html safety defaults on and can be turned off', () => {
  const on = normalizeScreenContent({ elements: [{ type: 'html', html: '<p>hi</p>' }] });
  assert.equal(on.elements[0].safety, true);
  const off = normalizeScreenContent({ elements: [
    { type: 'html', url: 'http://example.com/', safety: false }] });
  assert.equal(off.elements[0].safety, false);
  assert.throws(() => normalizeScreenContent({ elements: [
    { type: 'html', url: 'https://example.com/', safety: 'yes' }] }), /safety must be true or false/);
  assert.throws(() => normalizeScreenContent({ elements: [
    { type: 'html', url: 'javascript:alert(1)', safety: false }] }), /http or https/);
  assert.throws(() => normalizeScreenContent({ elements: [
    { type: 'html', html: '<p>x</p>', url: 'https://example.com/' }] }), /exactly one/);
});

test('screen html safety sandboxes iframe and sanitizes DOM clone', () => {
  withDocument(() => {
    const group = new THREE.Group();
    const screen = createScreen({ group, position: [0, 1.6, 0] });
    screen.setContent({ elements: [{ type: 'html', html: '<script>alert(1)</script><p>hi</p>' }] });
    const wrapper = document.body.children.at(-1);
    assert.equal(wrapper.children[0].attrs.sandbox, '');
    assert.equal(wrapper.children[0].srcdoc, '<script>alert(1)</script><p>hi</p>');
    screen.setContent({ elements: [{ type: 'html', html: '<p>hi</p>', safety: false }] });
    const wrapper2 = document.body.children.at(-1);
    assert.equal(wrapper2.children[0].attrs.sandbox, undefined);
    screen.dispose();
  });
  // sanitize: script child and event/javascript attrs are dropped from the clone
  const removed = [];
  const child = { tagName: 'SCRIPT', children: [], attributes: [], remove() { removed.push('script'); } };
  const link = { tagName: 'A', children: [],
    attributes: [{ name: 'href', value: 'javascript:alert(1)' }, { name: 'onclick', value: 'x()' }],
    removeAttribute(name) { removed.push(name); } };
  const root = { tagName: 'DIV', children: [child, link], attributes: [],
    cloneNode() { return this; } };
  sanitizeHtmlNode(root);
  assert.deepEqual(removed.sort(), ['href', 'onclick', 'script']);
});
