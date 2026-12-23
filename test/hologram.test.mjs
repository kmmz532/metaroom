import test from 'node:test';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import {
  createHologram, hologramLayout, hitRect, normalizeHologramContent
} from '../src/plugins/hologram/index.js';

const quizElements = () => [
  { type: 'text', text: '問題', size: 'title', align: 'center' },
  { type: 'text', text: '本文' },
  { type: 'row', children: [
    { type: 'button', id: 'a', label: 'A', onClick: () => {} },
    { type: 'button', id: 'b', label: 'B', tone: 'success', disabled: true, onClick: () => {} }
  ]},
  { type: 'row', children: [
    { type: 'button', id: 'c', label: 'C', tone: 'warning', onClick: () => {} },
    { type: 'button', id: 'd', label: 'D', disabled: true, onClick: () => {} }
  ]},
  { type: 'spacer' },
  { type: 'button', label: '次へ', onClick: () => {} }
];

test('hologram generic elements are laid out without overlap', () => {
  const entries = hologramLayout(quizElements());
  const buttons = entries.filter((e) => e.element.type === 'button');
  assert.deepEqual(buttons.map((b) => b.element.id), ['a', 'b', 'c', 'd', null]);
  // row の中は横並び、次の row は下
  assert.equal(buttons[0].rect.y, buttons[1].rect.y);
  assert.ok(buttons[1].rect.x > buttons[0].rect.x);
  assert.ok(buttons[2].rect.y > buttons[0].rect.y);
  assert.ok(buttons[4].rect.y > buttons[3].rect.y);
  for (const { rect } of entries) {
    assert.ok(rect.x >= 0 && rect.x + rect.width <= 1);
    assert.ok(rect.y >= 0 && rect.y + rect.height <= 1);
  }
  const rects = buttons.map((b) => b.rect);
  assert.equal(hitRect(rects, 0.2, rects[0].y + rects[0].height / 2), 0);
  assert.equal(hitRect(rects, 0.01, 0.5), -1);
  assert.deepEqual(hologramLayout([]), []);
});

test('hologram row flex splits width by ratio', () => {
  const entries = hologramLayout([
    { type: 'row', children: [
      { type: 'spacer' },
      { type: 'button', label: 'Go', flex: 2, onClick: () => {} },
      { type: 'spacer' }
    ]}
  ]);
  const button = entries.find((e) => e.element.type === 'button');
  assert.ok(button.rect.width > entries[0].rect.width * 1.9);
  assert.ok(Math.abs(button.rect.x + button.rect.width / 2 - 0.5) < 0.001);
});

test('hologram content rejects bad element declarations with reasons', () => {
  const content = normalizeHologramContent({ elements: quizElements() });
  assert.equal(content.elements.length, 6);
  assert.throws(() => normalizeHologramContent({ choices: ['A'] }), /elements|type/);
  assert.throws(() => normalizeHologramContent({ elements: [{ type: 'choice', label: 'A' }] }), /type/);
  // id は任意、onClick は必須
  assert.equal(normalizeHologramContent({ elements: [
    { type: 'button', label: 'A', onClick: () => {} }
  ]}).elements[0].id, null);
  assert.throws(() => normalizeHologramContent({ elements: [{ type: 'button', label: 'A' }] }), /onClick/);
  assert.throws(() => normalizeHologramContent({ elements: [
    { type: 'button', id: 1, label: 'A', onClick: () => {} }
  ]}), /id/);
  assert.throws(() => normalizeHologramContent({ elements: [
    { type: 'button', id: 'a', label: 'A', onClick: () => {} }, { type: 'button', id: 'a', label: 'B' }
  ]}), /duplicated/);
  assert.throws(() => normalizeHologramContent({ elements: [
    { type: 'button', label: 'A', tone: 'correct', onClick: () => {} }
  ]}), /tone/);
  assert.throws(() => normalizeHologramContent({ elements: [{ type: 'text' }] }), /text/);
  assert.throws(() => normalizeHologramContent({ elements: [{ type: 'row', children: [] }] }), /children/);
});

test('hologram caller customization: padding, width, style, custom draw', () => {
  const draw = () => {};
  const content = normalizeHologramContent({
    padding: 0.1, gap: 0.03,
    elements: [
      { type: 'text', text: '題', size: 'title', weight: 'normal', color: '#ff0',
        style: { fontScale: 1.5 } },
      { type: 'button', label: 'X', width: 0.4, alignSelf: 'center', onClick: () => {},
        style: { fill: '#123', stroke: '#456', color: '#fff', radius: 4 }, draw }
    ]
  });
  assert.equal(content.padding, 0.1);
  assert.equal(content.elements[0].weight, 'normal');
  assert.equal(content.elements[1].style.fill, '#123');
  assert.equal(content.elements[1].draw, draw);
  const entries = hologramLayout(content);
  const button = entries.find((e) => e.element.type === 'button');
  assert.equal(button.rect.width, 0.4);
  assert.ok(Math.abs(button.rect.x + button.rect.width / 2 - 0.5) < 0.001);
  assert.equal(entries[0].rect.x, 0.1);
  assert.throws(() => normalizeHologramContent({ padding: 0.6, elements: [] }), /padding/);
  assert.throws(() => normalizeHologramContent({ elements: [
    { type: 'button', label: 'X', draw: 'no', onClick: () => {} }
  ]}), /draw/);
});

test('hologram long text reserves height for wrapped lines', () => {
  const short = hologramLayout([{ type: 'text', text: '短い' }]);
  const long = hologramLayout([
    { type: 'text', text: 'これは長い説明文です。'.repeat(12) },
    { type: 'button', label: '次へ', onClick: () => {} }
  ]);
  assert.ok(long[0].rect.height > short[0].rect.height * 2);
  assert.ok(long[1].rect.y >= long[0].rect.y + long[0].rect.height);
  // 狭い幅（rowの中）ではさらに行数が増えて高くなる
  const narrow = hologramLayout([{ type: 'row', children: [
    { type: 'text', text: 'これは長い説明文です。'.repeat(6) },
    { type: 'spacer' }
  ]}]);
  const wide = hologramLayout([{ type: 'text', text: 'これは長い説明文です。'.repeat(6) }]);
  assert.ok(narrow[0].rect.height > wide[0].rect.height);
});

test('hologram unknown keys are rejected with reasons', () => {
  assert.throws(() => normalizeHologramContent({ elements: [
    { type: 'button', label: 'A', tonee: 'success', onClick: () => {} }
  ]}), /unknown.*tonee/);
  assert.throws(() => normalizeHologramContent({ elements: [
    { type: 'text', text: 'x', colour: '#fff' }
  ]}), /unknown.*colour/);
  assert.throws(() => normalizeHologramContent({ elements: [
    { type: 'button', label: 'A', onClick: () => {}, style: { filll: '#123' } }
  ]}), /unknown.*filll/);
  assert.throws(() => normalizeHologramContent({ elements: [
    { type: 'row', children: [{ type: 'text', text: 'x', onClick: () => {} }] }
  ]}), /unknown.*onClick/);
  assert.throws(() => createHologram({ widht: 3 }), /unknown.*widht/);
});

test('hologram nested row and column stack vertically inside a row', () => {
  const entries = hologramLayout([{ type: 'row', children: [
    { type: 'column', children: [
      { type: 'text', text: '上' },
      { type: 'button', id: 'lower', label: '下', onClick: () => {} }
    ]},
    { type: 'row', children: [
      { type: 'button', id: 'r1', label: '右1', onClick: () => {} },
      { type: 'button', id: 'r2', label: '右2', onClick: () => {} }
    ]}
  ]}]);
  const byId = Object.fromEntries(entries.filter((e) => e.element.id)
    .map((e) => [e.element.id, e.rect]));
  const top = entries.find((e) => e.element.type === 'text');
  assert.ok(byId.lower.y > top.rect.y);
  assert.equal(byId.lower.x, top.rect.x);
  assert.ok(byId.r1.x > byId.lower.x);
  assert.ok(byId.r2.x > byId.r1.x);
  for (const { rect } of entries) {
    assert.ok(rect.x >= 0 && rect.x + rect.width <= 1.001);
    assert.ok(rect.y >= 0 && rect.y + rect.height <= 1.001);
  }
});

test('hologram long button label wraps into taller button', () => {
  const entries = hologramLayout([{ type: 'row', children: [
    { type: 'button', id: 'long', label: 'とても長い選択肢のラベルですこれは折り返します', onClick: () => {} },
    { type: 'button', id: 'short', label: '短い', onClick: () => {} }
  ]}]);
  const long = entries.find((e) => e.element.id === 'long');
  assert.ok(long.rect.height > 0.12);
});

test('hologram sides: both readable/clickable, front only, double mirrored', () => {
  const previous = globalThis.document;
  const ctx = new Proxy({}, {
    get: (target, key) => key === 'measureText'
      ? (text) => ({ width: String(text).length * 10 })
      : target[key] ?? (() => {}),
    set: (target, key, value) => { target[key] = value; return true; }
  });
  globalThis.document = { createElement: () => ({
    width: 0, height: 0, getContext: () => ctx
  }) };
  try {
    const cameraAt = (z) => {
      const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 50);
      camera.position.set(0, 1.6, z);
      camera.lookAt(0, 1.6, 0);
      camera.updateMatrixWorld();
      return camera;
    };
    const make = (sides) => {
      const group = new THREE.Group();
      const hologram = createHologram({
        group, position: [0, 1.6, 0], ...(sides ? { sides } : {})
      });
      hologram.setContent({ elements: [
        { type: 'button', id: 'go', label: 'Go', onClick: () => {} }
      ] });
      group.updateMatrixWorld(true);
      return hologram;
    };
    const center = { x: 0, y: 0.35 }; // 上部のボタン位置

    const both = make(); // 既定は both
    assert.equal(both.sides, 'both');
    assert.ok(both.backPanel);
    assert.equal(both.panel.material.side, THREE.FrontSide);
    assert.equal(both.panel.renderOrder, -1);
    assert.equal(both.panel.material.depthTest, true);
    assert.equal(both.panel.material.depthWrite, true);
    assert.equal(both.backPanel.renderOrder, -1);
    assert.equal(both.pick(center, cameraAt(3))?.element.id, 'go');
    assert.equal(both.pick(center, cameraAt(-3))?.element.id, 'go');
    both.dispose();

    const front = make('front');
    assert.equal(front.backPanel, null);
    assert.equal(front.panel.material.side, THREE.FrontSide);
    assert.equal(front.panel.material.depthWrite, true);
    assert.equal(front.pick(center, cameraAt(3))?.element.id, 'go');
    assert.equal(front.pick(center, cameraAt(-3)), null);
    front.dispose();

    const dbl = make('double');
    assert.equal(dbl.backPanel, null);
    assert.equal(dbl.panel.material.side, THREE.DoubleSide);
    assert.equal(dbl.pick(center, cameraAt(3))?.element.id, 'go');
    assert.equal(dbl.pick(center, cameraAt(-3))?.element.id, 'go');
    dbl.dispose();

    assert.throws(() => make('back'), /sides must be both\/front\/double/);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});
