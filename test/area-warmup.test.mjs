import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createAreaWarmup } from '../src/world/area-warmup.js';

const box = () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());

function setup(extra, { busy = () => false, neighbors } = {}) {
  const scene = new THREE.Scene();
  const lobby = new THREE.Group();
  lobby.add(box());
  scene.add(lobby);
  const areas = [['lobby', { group: lobby }], ...extra(scene)];
  const compiled = [];
  const renderer = {
    info: { programs: [] },
    shadowMap: { enabled: false },
    getRenderTarget: () => null,
    setRenderTarget() {},
    initTexture() {},
    compile(object) {
      if (!object.material) return;
      compiled.push({ object, lobby: lobby.visible, fog: scene.fog });
      this.info.programs.push({ isReady: () => true, getUniforms() {}, getAttributes() {} });
    }
  };
  const state = { current: 'lobby' };
  const warmup = createAreaWarmup({ renderer, scene, camera: null, areas: { entries: () => areas }, currentId: () => state.current, neighbors, busy });
  const run = async (frames) => {
    for (let i = 0; i < frames; i++) {
      warmup.update(0.5);
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  return { scene, lobby, compiled, state, run };
}

test('waits for startup work to finish before warming hidden areas', async () => {
  let busy = true;
  const garden = new THREE.Group();
  garden.visible = false;
  garden.add(box());
  const { compiled, run } = setup((scene) => {
    scene.add(garden);
    return [['garden', { group: garden }]];
  }, { busy: () => busy });

  await run(30);
  assert.equal(compiled.length, 0);

  busy = false;
  await run(30);
  assert.ok(compiled.length > 0);
});

test('warms connected areas in nearby order and skips unrelated areas', async () => {
  const remote = new THREE.Group();
  const garden = new THREE.Group();
  const hall = new THREE.Group();
  remote.visible = garden.visible = hall.visible = false;
  remote.add(box());
  garden.add(box());
  hall.add(box());
  const { compiled, run } = setup((scene) => {
    scene.add(remote, garden, hall);
    return [
      ['remote', { group: remote }],
      ['garden', { group: garden }],
      ['hall', { group: hall }]
    ];
  }, { neighbors: () => ['hall', 'garden'] });

  await run(60);

  assert.equal(compiled[0]?.object, hall.children[0]);
  assert.ok(compiled.some(({ object }) => object === garden.children[0]));
  assert.equal(compiled.some(({ object }) => object === remote.children[0]), false);
});

test('reselects nearby areas after the player changes areas', async () => {
  const garden = new THREE.Group();
  const hall = new THREE.Group();
  const remote = new THREE.Group();
  garden.visible = hall.visible = remote.visible = false;
  garden.add(box());
  hall.add(box());
  remote.add(box());
  const connected = { lobby: ['hall'], hall: ['garden'], garden: ['hall'] };
  const { compiled, state, run } = setup((scene) => {
    scene.add(garden, hall, remote);
    return [
      ['garden', { group: garden }],
      ['hall', { group: hall }],
      ['remote', { group: remote }]
    ];
  }, { neighbors: (id) => connected[id] ?? [] });

  await run(40);
  assert.ok(compiled.some(({ object }) => object === hall.children[0]));

  state.current = 'hall';
  await run(40);

  assert.ok(compiled.some(({ object }) => object === garden.children[0]));
  assert.equal(compiled.some(({ object }) => object === remote.children[0]), false);
});

test('pauses an active warm-up while the app is busy and resumes afterward', async () => {
  let busy = false;
  const garden = new THREE.Group();
  garden.visible = false;
  garden.add(box(), box(), box(), box());
  const { compiled, run } = setup((scene) => {
    scene.add(garden);
    return [['garden', { group: garden }]];
  }, { busy: () => busy });

  await run(20);
  const before = compiled.length;
  assert.ok(before > 0);

  busy = true;
  await run(12);
  assert.equal(compiled.length, before);

  busy = false;
  await run(12);
  assert.ok(compiled.length > before);
});

test('compiles a hidden area as it will be shown and restores the current one', async () => {
  const garden = new THREE.Group();
  garden.visible = false;
  garden.add(box());
  const { lobby, compiled, run } = setup((scene) => {
    scene.add(garden);
    return [['garden', { group: garden }]];
  });
  await run(30);
  assert.ok(compiled.some(({ object }) => object === garden.children[0]));
  assert.ok(compiled.every((entry) => entry.lobby === false));
  assert.equal(lobby.visible, true);
  assert.equal(garden.visible, false);
});

function previewArea(scene, events) {
  const group = new THREE.Group();
  group.add(box(), box(), box(), box(), box(), box());
  return {
    async preview() {
      scene.add(group);
      return {
        group,
        show(draw) {
          scene.fog = 'hotel';
          draw();
          scene.fog = null;
        },
        dispose() {
          events.push('dispose');
          group.removeFromParent();
        }
      };
    }
  };
}

test('prepares an area built on entry through its preview and disposes it once', async () => {
  const events = [];
  const { scene, compiled, run } = setup((scene) => [['hotel', previewArea(scene, events)]]);
  await run(40);
  assert.ok(compiled.length >= 6);
  assert.ok(compiled.every((entry) => entry.fog === 'hotel'));
  assert.equal(scene.fog, null);
  assert.deepEqual(events, ['dispose']);
});

test('drops the preview when the player enters that area first', async () => {
  const events = [];
  const { compiled, state, run } = setup((scene) => [['hotel', previewArea(scene, events)]]);
  await run(20);
  const before = compiled.length;
  state.current = 'hotel';
  await run(10);
  assert.deepEqual(events, ['dispose']);
  assert.equal(compiled.length, before);
});
