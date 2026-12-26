import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createRoomWarmup } from '../src/world/area-warmup.js';

const box = () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());

function setup(extra, { busy = () => false, neighbors, now } = {}) {
  const scene = new THREE.Scene();
  const lobby = new THREE.Group();
  lobby.add(box());
  scene.add(lobby);
  const rooms = [['lobby', { group: lobby }], ...extra(scene)];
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
  const warmup = createRoomWarmup({ renderer, scene, camera: null, rooms: { entries: () => rooms }, currentId: () => state.current, neighbors, busy, now });
  const run = async (frames) => {
    for (let i = 0; i < frames; i++) {
      warmup.update(0.5);
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  return { scene, lobby, compiled, state, run, warmup };
}

test('waits for startup work to finish before warming hidden rooms', async () => {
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

test('Contextの復帰で失われたシェーダーを、もう一度準備する', async () => {
  const garden = new THREE.Group();
  garden.visible = false;
  garden.add(box());
  const { compiled, run, warmup } = setup((scene) => {
    scene.add(garden);
    return [['garden', { group: garden }]];
  });
  await run(30);
  const first = compiled.length;
  assert.ok(first > 0);
  await run(30);
  assert.equal(compiled.length, first);
  warmup.restart();
  await run(30);
  assert.equal(compiled.length, first * 2);
});

test('warms connected rooms in nearby order and skips unrelated rooms', async () => {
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

test('reselects nearby rooms after the player changes rooms', async () => {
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

test('compiles a hidden room as it will be shown and restores the current one', async () => {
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

function previewRoom(scene, events) {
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

test('prepares an room built on entry through its preview and disposes it once', async () => {
  const events = [];
  const { scene, compiled, run } = setup((scene) => [['hotel', previewRoom(scene, events)]]);
  await run(40);
  assert.ok(compiled.length >= 6);
  assert.ok(compiled.every((entry) => entry.fog === 'hotel'));
  assert.equal(scene.fog, null);
  assert.deepEqual(events, ['dispose']);
});

test('drops the preview when the player enters that room first', async () => {
  const events = [];
  const { compiled, state, run } = setup((scene) => [['hotel', previewRoom(scene, events)]]);
  await run(20);
  const before = compiled.length;
  state.current = 'hotel';
  await run(10);
  assert.deepEqual(events, ['dispose']);
  assert.equal(compiled.length, before);
});

test('a room whose materials never arrive does not stop the other rooms from warming', async () => {
  const stuck = new THREE.Group();
  const garden = new THREE.Group();
  stuck.visible = garden.visible = false;
  stuck.add(box());
  garden.add(box());
  let time = 0, previews = 0;
  const { compiled, run } = setup((scene) => {
    scene.add(stuck, garden);
    return [
      ['stuck', { group: stuck, prepare: () => new Promise(() => {}) }],
      ['silent', { preview: () => new Promise(() => {}) }],
      ['broken', { preview: () => { previews++; throw new Error('404'); } }],
      ['garden', { group: garden }]
    ];
  }, { now: () => (time += 500) });
  const warn = console.warn;
  console.warn = () => {};
  try { await run(250); } finally { console.warn = warn; }
  assert.equal(previews, 1);
  assert.ok(compiled.some(({ object }) => object === garden.children[0]));
});

test('a room whose build or materials fail is still shown, and is not retried every frame', async () => {
  const { createPluginHost } = await import('../src/plugins.js');
  const { createRooms } = await import('../src/world/areas.js');
  const { prepareRoom } = await import('../src/world/area-build.js');
  const warned = [], warn = console.warn;
  console.warn = (...args) => warned.push(args[0]);
  try {
    const host = createPluginHost();
    const room = { group: new THREE.Group(), bounds: { minX: -1, maxX: 1, minZ: -1, maxZ: 1 }, builds: 0,
      build() { this.builds++; throw new Error('broken'); }, prepare() { throw new Error('404'); } };
    room.group.visible = false;
    host.registries.register('room', 'broken', room);
    const rooms = createRooms(host);
    const position = { x: 5, z: 0 };
    for (let i = 0; i < 5; i++) { rooms.updateVisibility(); rooms.clamp(position); prepareRoom(room); }
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(room.builds, 1);
    assert.equal(room.group.visible, true);
    assert.equal(position.x, 1);
    assert.equal(prepareRoom(room), true);
    assert.deepEqual(warned, ['Room build failed', 'Room preparation failed']);
  } finally { console.warn = warn; }
});
