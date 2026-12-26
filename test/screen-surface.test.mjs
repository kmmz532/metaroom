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

test('html を貼った面は、裏側からも正しい向きで重なり、部屋が非表示になると隠れる', () => {
  const size = { innerWidth: globalThis.innerWidth, innerHeight: globalThis.innerHeight };
  Object.assign(globalThis, { innerWidth: 800, innerHeight: 600 });
  try {
    withDocument(() => {
      const cameraAt = (z) => {
        const camera = new THREE.PerspectiveCamera(60, 800 / 600, 0.1, 50);
        camera.position.set(0, 1.6, z);
        camera.lookAt(0, 1.6, 0);
        camera.updateMatrixWorld();
        return camera;
      };
      // 要素の左上と右上が、画面の横のどこに写るか
      const edges = ({ transform, width }) => {
        const m = transform.slice('matrix3d('.length, -1).split(',').map(Number);
        const across = (x) => (m[0] * x + m[12]) / (m[3] * x + m[15]);
        return [across(0), across(Number.parseFloat(width))].map(Math.round);
      };
      const show = (sides, z) => {
        const listeners = {};
        const room = new THREE.Group(), group = new THREE.Group();
        room.add(group);
        const screen = createScreen({ group, position: [0, 1.6, 0], sides, camera: cameraAt(z),
          hooks: { on: (name, run) => { listeners[name] = run; } } });
        screen.setContent({ elements: [{ type: 'html', html: '<p>hi</p>', height: 0.5 }] });
        return { room, style: document.body.children.at(-1).style, frame: () => listeners.frame(0.1), screen };
      };
      for (const z of [3, -3]) {
        const { room, style, frame } = show('both', z);
        assert.equal(style.visibility, 'visible');
        const [left, right] = edges(style);
        assert.ok(left < right && left + right === 800, `${z}: ${left}, ${right}`);
        room.visible = false; // 面の親ではなく、さらに外側の部屋を隠す
        frame();
        assert.equal(style.visibility, 'hidden');
        room.visible = true;
        frame();
        assert.equal(style.visibility, 'visible');
      }
      assert.equal(show('front', -3).style.visibility, 'hidden');
      const [left, right] = edges(show('double', -3).style);
      assert.ok(left > right, '裏は鏡像');
    });
  } finally { Object.assign(globalThis, size); }
});

test('面に届く距離は、離れて見る3人称のカメラではなくアバターから測る', () => {
  withDocument(() => {
    const filters = {};
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 50);
    camera.position.set(0, 1.6, -5.4);
    camera.lookAt(0, 1.6, 0);
    camera.updateMatrixWorld();
    const group = new THREE.Group();
    let clicks = 0;
    const screen = createScreen({ group, position: [0, 1.6, 0], reach: 4.5, camera,
      hooks: { on() {}, filter: (name, run) => { filters[name] = run; } } });
    screen.setContent({ padding: 0, elements: [{ type: 'button', label: 'Go', height: 1, onClick: () => clicks++ }] });
    group.updateMatrixWorld(true);
    const event = { clientX: 50, clientY: 50, target: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) } };
    const click = (body) => filters['input:primary-start'](false, event, body);
    assert.equal(click({ x: 0, y: 0, z: -2 }), true);
    assert.equal(click({ x: 0, y: 0, z: -4.6 }), false);
    assert.equal(click(), false, 'アバターがない場合はカメラから測る');
    assert.equal(clicks, 1);
  });
});

test('押せるボタンを狙っている間は press、面のほかの場所では aim を返し、外れると強調を消す', () => {
  withDocument(() => {
    const filters = {};
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 50);
    camera.position.set(0, 1.6, 3);
    camera.updateMatrixWorld();
    const group = new THREE.Group();
    const screen = createScreen({ group, position: [0, 1.6, 0], camera,
      hooks: { on() {}, filter: (name, run) => { filters[name] = run; } } });
    const button = { type: 'button', label: 'Go', height: 0.4, onClick() {} };
    const setButton = (extra) => screen.setContent({ padding: 0, elements: [{ ...button, ...extra }] });
    setButton();
    group.updateMatrixWorld(true);
    const hover = (at, state = false) => filters['input:hover'](state, at, { x: 0, y: 0, z: 2 });
    const { map } = screen.panel.material;
    const redraws = (run) => { const before = map.version; run(); return map.version - before; };
    const onButton = { x: 0, y: 0.2 };
    assert.equal(redraws(() => assert.equal(hover(onButton), 'press')), 1);
    assert.equal(redraws(() => assert.equal(hover(onButton), 'press')), 0, '同じボタンの間は描き直さない');
    assert.equal(redraws(() => assert.equal(hover({ x: 0, y: -0.2 }), 'aim')), 1);
    assert.equal(hover({ x: 0, y: 0.95 }), false);
    hover(onButton);
    assert.equal(redraws(() => assert.equal(hover(null), false)), 1, '狙えなくなったら強調を消す');
    assert.equal(hover(onButton, 'busy'), 'busy', 'ほかの操作に使われる間は強調しない');
    setButton({ disabled: true });
    assert.equal(hover(onButton), false);
    screen.dispose();
  });
});
