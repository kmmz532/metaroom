import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createHitchLog } from '../src/hitch-log.js';
import { createShaderQueue, createShaderReadiness, shaderSamples } from '../src/shader-readiness.js';

const mesh = (material) => new THREE.Mesh(new THREE.BoxGeometry(), material);

function setup() {
  const scene = new THREE.Scene();
  scene.add(mesh(new THREE.MeshBasicMaterial()));
  const state = { ready: false, area: 'a', time: 0, target: null, compiled: 0, finished: 0, made: new Set() };
  const renderer = {
    info: { programs: [] },
    shadowMap: { enabled: false },
    xr: { isPresenting: false },
    getRenderTarget: () => state.target,
    setRenderTarget: (target) => (state.target = target),
    // three.js と同じく、素材と描く先の組ごとに1度だけ作る
    compile(object) {
      object.traverse(({ material }) => {
        const id = material && material.uuid + Boolean(state.target);
        if (!material || state.made.has(id)) return;
        state.made.add(id);
        state.compiled++;
        this.info.programs.push({ isReady: () => state.ready, getUniforms() {}, getAttributes() {} });
      });
    }
  };
  const others = [];
  const readiness = createShaderReadiness({ renderer, scene, key: () => state.area, loading: () => state.loading, onReady: () => state.finished++, others: () => others, now: () => state.time });
  let drawn = 0;
  const frame = ({ arm = true } = {}) => {
    const before = drawn;
    if (arm) readiness.arm();
    readiness.wrap(() => drawn++, null)();
    return drawn > before;
  };
  return { scene, renderer, state, frame, readiness, others };
}

test('samples one object per material and skips hidden subtrees', () => {
  const scene = new THREE.Scene();
  const shared = new THREE.MeshBasicMaterial();
  const hidden = new THREE.Group();
  hidden.visible = false;
  hidden.add(mesh(new THREE.MeshBasicMaterial()));
  scene.add(mesh(shared), mesh(shared), hidden);
  assert.equal(shaderSamples(scene).length, 1);
  assert.equal(shaderSamples(scene, () => false).length, 2);
});

test('視点によって出し入れする物は、隠れていてもシェーダーを準備する', () => {
  const { scene, state, frame } = setup();
  const wall = new THREE.Group();
  const unused = mesh(new THREE.MeshBasicMaterial());
  unused.visible = false;
  wall.add(mesh(new THREE.MeshBasicMaterial()), unused);
  wall.visible = false;
  wall.userData.prepareHidden = true;
  scene.add(wall);
  state.ready = true;
  for (let i = 0; i < 20 && !frame(); i++);
  assert.ok(state.made.has(`${wall.children[0].material.uuid}false`));
});

test('隠れている物は、待たずに描き始めた後に用意する。ほかの部屋の物は除く', () => {
  const { scene, state, frame, readiness, others } = setup();
  const [hidden, room] = [mesh(new THREE.MeshBasicMaterial()), mesh(new THREE.MeshBasicMaterial())];
  hidden.visible = room.visible = false;
  others.push(room);
  scene.add(hidden, room);
  assert.equal(frame(), false);
  assert.ok(!state.made.has(`${hidden.material.uuid}false`), '描き始めるまでは用意しない');
  state.ready = true;
  while (!frame());
  state.ready = false;
  for (let i = 0; i < 5; i++) assert.equal(frame(), true, '用意の間も描き続ける');
  assert.ok(state.made.has(`${hidden.material.uuid}false`));
  assert.ok(!state.made.has(`${room.material.uuid}false`));
  state.ready = true;
  for (let i = 0; i < 5; i++) frame();
  assert.equal(readiness.preparing(), false);
});

test('prepare は、描画を続けながら用意し、済むと ready になる', async () => {
  const { state, frame, readiness } = setup();
  state.ready = true;
  while (!frame());
  state.ready = false;
  const ticket = readiness.prepare(mesh(new THREE.MeshBasicMaterial()));
  assert.equal(readiness.preparing(), true);
  for (let i = 0; i < 3; i++) assert.equal(frame(), true);
  assert.equal(ticket.ready, false);
  state.ready = true;
  frame();
  assert.equal(ticket.ready, true);
  await ticket.done;
  const lost = readiness.prepare(mesh(new THREE.MeshBasicMaterial()));
  readiness.invalidate();
  assert.equal(lost.ready, true, 'Context を失っても、待ち続けない');
});

test('holds the picture until shaders are ready, then again only when the area changes', () => {
  const { scene, state, frame } = setup();
  assert.equal(frame(), false);
  assert.equal(frame(), false);
  state.ready = true;
  assert.equal(frame(), true);
  assert.equal(frame(), true);
  assert.equal(state.compiled, 1);
  state.ready = false;
  state.area = 'b';
  scene.add(mesh(new THREE.MeshBasicMaterial()));
  assert.equal(frame(), false);
  assert.equal(state.compiled, 2);
});

test('draws anyway after the time limit', () => {
  const { state, frame } = setup();
  assert.equal(frame(), false);
  state.time = 60000;
  assert.equal(frame(), true);
});

test('準備が進む間は待ち続け、進まなくなってから描く', () => {
  const { scene, renderer, state, frame } = setup();
  for (let i = 0; i < 3; i++) scene.add(mesh(new THREE.MeshBasicMaterial()));
  assert.equal(frame(), false);
  for (const [i, program] of renderer.info.programs.slice(0, 3).entries()) {
    state.time = (i + 1) * 20000;
    program.isReady = () => true;
    assert.equal(frame(), false, '残りがあり、進んでいる');
  }
  state.time += 29000;
  assert.equal(frame(), false);
  state.time += 2000;
  assert.equal(frame(), true);
});

test('waits for materials to load before choosing shaders, up to a limit', () => {
  const { state, frame } = setup();
  state.loading = true;
  state.ready = true;
  assert.equal(frame(), false);
  assert.equal(state.compiled, 0);
  state.time = 2500;
  assert.equal(frame(), true);
  assert.equal(state.compiled, 1);
});

test('includes objects that appear while waiting', () => {
  const { scene, state, frame } = setup();
  assert.equal(frame(), false);
  scene.add(mesh(new THREE.MeshBasicMaterial()));
  state.ready = true;
  assert.equal(frame(), true);
  assert.equal(state.compiled, 2);
});

test('waits for shaders that something else started', () => {
  const { renderer, state, frame } = setup();
  let other = false;
  renderer.info.programs.push({ isReady: () => other, getUniforms() {}, getAttributes() {} });
  state.ready = true;
  assert.equal(frame(), false);
  other = true;
  assert.equal(frame(), true);
});

test('does not wait for shaders discarded while waiting', () => {
  const { renderer, state, frame } = setup();
  const discarded = { isReady: () => false, getUniforms() {}, getAttributes() {} };
  renderer.info.programs.push(discarded);
  state.ready = true;
  assert.equal(frame(), false);
  renderer.info.programs.splice(renderer.info.programs.indexOf(discarded), 1);
  assert.equal(frame(), true);
});

test('never holds photos or VR', () => {
  const { renderer, frame } = setup();
  assert.equal(frame({ arm: false }), true);
  renderer.xr.isPresenting = true;
  assert.equal(frame(), true);
});

test('holds draws to a texture and reports that nothing was drawn', () => {
  const { state, frame, readiness } = setup();
  state.target = {};
  assert.equal(frame(), false);
  readiness.arm();
  assert.equal(readiness.wrap(() => true, null)(), false);
  state.ready = true;
  assert.equal(frame(), true);
});

test('stops waiting when VR starts in the middle', () => {
  const { renderer, frame, readiness } = setup();
  assert.equal(frame(), false);
  assert.equal(readiness.waiting(), true);
  renderer.xr.isPresenting = true;
  assert.equal(frame(), true);
  assert.equal(readiness.waiting(), false);
});

test('compiles the texture variant when an object redraws the scene', () => {
  const { scene, state, frame } = setup();
  scene.children[0].onBeforeRender = () => {};
  frame();
  assert.equal(state.compiled, 2);
  assert.equal(state.target, null);
});

test('records heavy frames with what was created in them', () => {
  let time = 0;
  const info = { programs: [], memory: { textures: 0 } };
  const seen = [];
  const log = createHitchLog({ renderer: { info }, now: () => time, onHitch: (entry) => seen.push(entry) });
  const run = (start, work, options, body = () => {}) => {
    time = start;
    log.measure(() => {
      body();
      time += work;
    }, options);
  };
  run(0, 5);
  run(16, 200, {}, () => info.programs.push({}, {}));
  assert.deepEqual(seen, [{ at: 16, gap: 16, work: 200, programs: 2, textures: 0 }]);
  run(220, 5, { paced: true });
  run(1000, 5, { paced: true });
  assert.equal(log.entries().length, 1);
  log.skip();
  run(9000, 5);
  assert.equal(log.entries().length, 1);
  run(9500, 5);
  assert.equal(log.entries().length, 2);
});

test('context restoration restarts readiness for the same area', () => {
  const { state, frame, readiness } = setup();
  state.ready = true;
  assert.equal(frame(), true);
  readiness.invalidate();
  state.ready = false;
  assert.equal(frame(), false);
  state.ready = true;
  assert.equal(frame(), true);
});

test('待つのを終えたことを1度だけ知らせる（押し続けている入力で動き出せるよう、次のフレームを描くため）', () => {
  const { state, frame } = setup();
  frame();
  assert.equal(state.finished, 0);
  state.ready = true;
  frame();
  frame();
  assert.equal(state.finished, 1);
});

test('頼まれた物は、急がない物より先に用意する', () => {
  const order = [];
  const renderer = {
    info: { programs: [] }, shadowMap: { enabled: false },
    getRenderTarget: () => null, setRenderTarget() {}, initTexture() {},
    render() {},
    compile: (objects) => objects.traverse?.((object) => { if (object.name) order.push(object.name); })
  };
  const named = (name) => Object.assign(mesh(new THREE.MeshBasicMaterial()), { name });
  const queue = createShaderQueue({ renderer, scene: new THREE.Scene() });
  queue.prepare([named('裏1')], { background: true });
  queue.prepare([named('裏2')], { background: true });
  queue.prepare([named('先1')]);
  queue.prepare([named('先2')]);
  for (let i = 0; i < 20 && queue.busy; i++) queue.step(new THREE.Camera());
  assert.deepEqual(order, ['先1', '先2', '裏1', '裏2']);
});

test('gather の処理を終えてから、シェーダーを調べて描く', () => {
  const scene = new THREE.Scene(), log = [];
  const renderer = {
    info: { programs: [] }, shadowMap: { enabled: false }, xr: { isPresenting: false }, getRenderTarget: () => null, setRenderTarget() {},
    compile: (object) => { object.traverse((each) => { if (each.material) log.push('compile'); }); }
  };
  let time = 0;
  function* work() { log.push('a'); time += 100; yield; log.push('b'); scene.add(mesh(new THREE.MeshBasicMaterial())); }
  const readiness = createShaderReadiness({ renderer, scene, gather: () => [work()], now: () => time });
  const frame = () => { readiness.arm(); return readiness.wrap(() => log.push('draw'), null)(); };
  assert.equal(frame(), false);
  assert.deepEqual(log, ['a'], '長い処理は、フレームに分ける');
  for (let i = 0; i < 5 && log.at(-1) !== 'draw'; i++) frame();
  assert.deepEqual(log.slice(0, 3), ['a', 'b', 'compile']);
  assert.equal(log.at(-1), 'draw');
});

test('映り込みを使う物を、最初に1つだけ準備する', () => {
  const scene = new THREE.Scene(), batches = [];
  scene.add(mesh(new THREE.MeshBasicMaterial()), mesh(new THREE.MeshBasicMaterial()), mesh(new THREE.MeshStandardMaterial()));
  scene.environment = new THREE.Texture();
  const renderer = {
    info: { programs: [] }, shadowMap: { enabled: false }, xr: { isPresenting: false }, getRenderTarget: () => null, setRenderTarget() {}, initTexture() {},
    compile: (object) => { const types = []; object.traverse(({ material }) => { if (material) types.push(material.type); }); if (types.length) batches.push(types); }
  };
  const readiness = createShaderReadiness({ renderer, scene });
  for (let i = 0; i < 5 && !batches[1]; i++) { readiness.arm(); readiness.wrap(() => {}, null)(); }
  assert.deepEqual(batches[0], ['MeshStandardMaterial']);
  assert.equal(batches[1].length, 3);
});
