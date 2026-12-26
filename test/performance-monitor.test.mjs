import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createDebugLog } from '../src/debug.js';
import { createPerformanceMonitor, sceneStatistics, statistics } from '../src/performance-monitor.js';
import { createPluginHost } from '../src/plugins.js';

function setup() {
  const state = { time: 0, place: 'room' };
  const info = {
    autoReset: true,
    render: { calls: 0, triangles: 0 },
    memory: { textures: 3, geometries: 4 },
    programs: [{}, {}],
    reset() {
      this.render.calls = 0;
      this.render.triangles = 0;
    }
  };
  const renderer = { info, getPixelRatio: () => 1 };
  const monitor = createPerformanceMonitor({ renderer, place: () => state.place, now: () => state.time });
  const frame = (at, work, calls = 10) => {
    state.time = at;
    monitor.frame(() => {
      state.time += work;
      monitor.render(() => {
        state.time += 1;
        info.render.calls += calls;
      });
    });
  };
  return { monitor, frame, state, renderer };
}

test('summarises frames per place and per second', () => {
  const { monitor, frame, state } = setup();
  for (let i = 0; i < 70; i++) frame(i * 20, 3);
  state.place = 'garden';
  frame(1400, 49, 50);
  const { places, seconds } = monitor.data();
  assert.equal(places.room.frames, 70);
  assert.equal(places.room.cpu.avg, 4);
  assert.equal(places.room.render.avg, 1);
  assert.equal(places.room.renderScopes.avg, 1);
  assert.equal(places.room.interval.p50, 20);
  assert.equal(places.garden.cpu.max, 50);
  assert.equal(places.garden.calls.max, 50);
  assert.equal(seconds[0].fps, 50);
  assert.equal(seconds[0].place, 'room');
  assert.match(monitor.report(), /room \| 70\(0\)/);
  monitor.reset();
  assert.deepEqual(monitor.data().places, {});
});

test('separates normal rendering from background warm-up work', () => {
  const { monitor, state } = setup();
  monitor.frame(() => {
    monitor.render(() => { state.time += 2; });
    monitor.render(() => { state.time += 7; }, { background: true });
  });
  const place = monitor.data().places.room;
  assert.equal(place.render.avg, 2);
  assert.equal(place.warmup.avg, 7);
  assert.equal(place.renderScopes.avg, 1);
  assert.equal(place.warmupScopes.avg, 1);
  assert.match(monitor.report(), /warmup/);
});

test('charges time to the plugin that spent it, not to the caller', () => {
  const { monitor, state } = setup();
  const host = createPluginHost({ measure: monitor.measure });
  host.use({ id: 'inner', setup: ({ hooks }) => hooks.on('inner', () => (state.time += 5)) });
  host.use({
    id: 'outer',
    setup: ({ hooks }) =>
      hooks.on('tick', () => {
        state.time += 2;
        hooks.emit('inner');
      })
  });
  monitor.frame(() => host.hooks.emit('tick'));
  assert.deepEqual(monitor.data().plugins, [
    { id: 'inner', perFrame: 5, p95: 5, max: 5, maxCall: 5 },
    { id: 'outer', perFrame: 2, p95: 2, max: 2, maxCall: 2 }
  ]);
});


test('breaks plugin timings down by hook and core timings down by event', () => {
  const { monitor, state } = setup();
  const host = createPluginHost({ measure: monitor.measure });
  host.hooks.setMeasure((owner, name, fn) => monitor.measure(owner, fn, name));
  host.hooks.on('frame', () => { state.time += 3; });
  host.use({
    id: 'code-lab',
    setup: ({ hooks }) => hooks.on('simulation:tick', () => { state.time += 7; })
  });
  monitor.frame(() => {
    host.hooks.emit('frame');
    host.hooks.emit('simulation:tick');
  });
  const scopes = Object.fromEntries(monitor.data().scopes.map((entry) => [entry.id, entry]));
  assert.equal(scopes['core:frame'].perFrame, 3);
  assert.equal(scopes['code-lab:simulation:tick'].perFrame, 7);
  assert.match(monitor.report(), /\[hooks\/phases\]/);
  monitor.reset();
  assert.deepEqual(monitor.data().scopes, []);
});

test('observes Long Tasks only while detailed diagnostics are enabled', (t) => {
  const original = globalThis.PerformanceObserver;
  class FakePerformanceObserver {
    static supportedEntryTypes = ['longtask'];
    static instance;
    constructor(callback) {
      this.callback = callback;
      this.disconnected = false;
      FakePerformanceObserver.instance = this;
    }
    observe(options) {
      this.options = options;
    }
    disconnect() {
      this.disconnected = true;
    }
  }
  globalThis.PerformanceObserver = FakePerformanceObserver;
  t.after(() => {
    if (original === undefined) delete globalThis.PerformanceObserver;
    else globalThis.PerformanceObserver = original;
  });

  const { monitor } = setup();
  monitor.setDetailedEnabled(true);
  const observer = FakePerformanceObserver.instance;
  assert.deepEqual(observer.options, { type: 'longtask', buffered: true });
  observer.callback({ getEntries: () => [{ startTime: 12.34, duration: 75.67 }] });
  assert.deepEqual(monitor.data().longTasks, {
    status: 'active',
    entries: [{ at: 12.3, duration: 75.7 }]
  });
  monitor.setDetailedEnabled(false);
  assert.equal(observer.disconnected, true);
  assert.equal(monitor.data().longTasks.status, 'inactive');
});

test('counts only visible objects in the scene breakdown', () => {
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  group.name = 'desk';
  const box = () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const hidden = box();
  hidden.visible = false;
  group.add(box(), box(), hidden);
  scene.add(group, new THREE.PointLight());
  const stats = sceneStatistics(scene);
  assert.equal(stats.meshes, 2);
  assert.equal(stats.triangles, 24);
  assert.equal(stats.lights, 1);
  assert.deepEqual(stats.top, [{ name: 'desk', meshes: 2, triangles: 24 }]);
  assert.equal(statistics([]), null);
  assert.equal(statistics(Array.from({ length: 20 }, (_, i) => i + 1)).p95, 19);
});

test('adds sections and details to the debug log', (t) => {
  const keep = ['innerWidth', 'innerHeight', 'devicePixelRatio'].map((key) => [key, globalThis[key]]);
  Object.assign(globalThis, { innerWidth: 1, innerHeight: 1, devicePixelRatio: 1 });
  t.after(() => Object.assign(globalThis, Object.fromEntries(keep)));
  const log = createDebugLog({ enabled: true });
  log.sections.push(({ live }) => `live ${live}`);
  log.details.push(() => ({ performance: 1 }));
  assert.match(log.summary(), /live false/);
  assert.equal(log.data().performance, 1);
});

test('Contextの復帰で renderer.info が作り直されても、描画回数を数える', () => {
  const { monitor, renderer, state } = setup();
  const next = { ...renderer.info, render: { calls: 0, triangles: 0 } };
  renderer.info = next;
  monitor.restart();
  monitor.frame(() => {
    next.render.calls += 7;
  });
  assert.equal(monitor.data().places[state.place].calls.max, 7);
});
