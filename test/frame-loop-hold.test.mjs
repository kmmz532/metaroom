import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createFrameLoop } from '../src/frame-loop.js';

function setup(t) {
  const saved = globalThis.document;
  globalThis.document = { hidden: false, addEventListener: () => {}, removeEventListener: () => {} };
  t.after(() => { globalThis.document = saved; });
  const log = [], none = () => {};
  let frame = null, held = false, notice = false;
  const loop = createFrameLoop({
    renderer: { xr: { isPresenting: false }, domElement: {}, setAnimationLoop: (next) => { frame = next; }, render: () => log.push('draw') },
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    hooks: { emit: none, applyFilters: (_name, value) => value, needsContinuous: () => false, continuousListeners: () => [] },
    quality: { update: none, state: { quality: 'high' } },
    graphics: { frameRate: { value: 'unlimited' }, onDemandRendering: { value: true } },
    modal: { isOpen: () => false },
    monitor: { measure: (_owner, fn) => fn, frame: (fn) => fn(), skip: none },
    hitchLog: { measure: (fn) => fn(), skip: none },
    readiness: { arm: none, waiting: () => false, preparing: () => false },
    waitingNotice: { update: (on) => { notice = on; }, visible: () => notice },
    listen: none, maxDelta: 0.05, debugging: () => false, isDisposed: () => false, held: () => held
  });
  t.after(() => loop.stop());
  loop.start(() => { log.push('update'); });
  return { loop, log, frame: (time) => frame?.(time), hold: (on) => { held = on; }, notice: () => notice, running: () => frame !== null };
}

test('描画を始めた後に組み立てが始まっても、終わるまで更新も描画もしない', (t) => {
  const state = setup(t);
  state.hold(true);
  state.frame(100);
  state.frame(120);
  assert.deepEqual(state.log, []);
  assert.equal(state.notice(), true, '「読み込み中」を出す');
  assert.equal(state.running(), true, '組み上がるのを待ち続ける');
});

test('組み上がった後の最初のフレームを描くまでは、準備中とみなす', (t) => {
  const state = setup(t);
  state.hold(true);
  state.frame(100);
  state.hold(false);
  assert.equal(state.loop.holding(), true);
  state.frame(200);
  assert.deepEqual(state.log, ['update', 'draw']);
  assert.equal(state.loop.holding(), false);
  assert.equal(state.notice(), false);
});
