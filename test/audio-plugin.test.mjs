import assert from 'node:assert/strict';
import test from 'node:test';
import { createHooks } from '../src/plugins.js';

// audio プラグインが音の唯一の入口。volume/shared を正とし、
// 旧名 gain/share と at 付きの既定共有は今までの呼び出しのまま動く。
async function setupAudio() {
  const listeners = {};
  const sources = [];
  const levels = [];
  globalThis.window = { addEventListener: (name, run) => { listeners[name] = run; } };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
  const node = (extra) => ({ connect: (to) => to, disconnect() {}, ...extra });
  globalThis.AudioContext = class {
    state = 'running';
    currentTime = 0;
    destination = {};
    decodeAudioData = async () => ({});
    createGain() { const n = node({ gain: { value: 0, setTargetAtTime(v) { this.value = v; }, cancelScheduledValues() {} } }); levels.push(n); return n; }
    createStereoPanner() { return node({ pan: { value: 0, setTargetAtTime(v) { this.value = v; } } }); }
    createBufferSource() {
      const n = node({ started: 0, stopped: 0, playbackRate: { value: 1 }, start() { n.started++; }, stop() { n.stopped++; } });
      sources.push(n);
      return n;
    }
  };
  const hooks = createHooks();
  const sent = [];
  hooks.on('multiplayer:send', (name, data) => sent.push([name, data]));
  const { default: audio } = await import('../src/plugins/audio/index.js');
  const context = {
    hooks,
    assets: { url: (name) => (name === 'audio/click' ? 'click.mp3' : null), names: () => [] },
    settings: { addSection() {} },
    t: (key) => key,
    onDispose() {}
  };
  const api = audio({}).setup(context);
  listeners.pointerdown(); // 最初の操作で AudioContext を作る
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
  const cleanup = () => {
    globalThis.fetch = realFetch;
    for (const name of ['window', 'localStorage', 'AudioContext']) delete globalThis[name];
  };
  return { api, hooks, sent, sources, levels, settle, cleanup };
}

test('playSfx volume/shared/at sends to participants and returns a stop handle', async () => {
  const { api, sent, sources, settle, cleanup } = await setupAudio();
  try {
    const handle = api.playSfx('./bell.mp3', { volume: 0.5, shared: true, at: [0, 1, -3], rate: 1.2 });
    assert.equal(typeof handle.stop, 'function');
    assert.deepEqual(sent, [['audio:sfx', { name: './bell.mp3', gain: 0.5, rate: 1.2, at: [0, 1, -3] }]]);
    await settle();
    assert.equal(sources.length, 1);
    assert.equal(sources[0].playbackRate.value, 1.2);
    // shared なし・at なしは送らない。at だけなら従来どおり送る。shared: false なら送らない
    api.playSfx('./bell.mp3');
    api.playSfx('audio/click', { at: { x: 1, y: 0, z: 0 }, gain: 0.3 });
    api.playSfx('audio/click', { at: [0, 0, 0], shared: false });
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1][1], { name: 'audio/click', gain: 0.3, rate: 1, at: [1, 0, 0] });
    // 旧名 share も使える
    api.playSfx('./bell.mp3', { share: true });
    assert.equal(sent.length, 3);
    assert.deepEqual(sent[2][1], { name: './bell.mp3', gain: 1, rate: 1 });
  } finally { cleanup(); }
});

test('playSfx rejects conflicting aliases and bad options with reasons', async () => {
  const { api, cleanup } = await setupAudio();
  try {
    assert.throws(() => api.playSfx('./bell.mp3', { volume: 0.5, gain: 0.8 }), /同じ意味/);
    assert.throws(() => api.playSfx('./bell.mp3', { shared: true, share: false }), /同じ意味/);
    assert.throws(() => api.playSfx('./bell.mp3', { loudness: 2 }), /知らないオプション loudness/);
    assert.throws(() => api.playSfx('./bell.mp3', { pan: 2 }), /pan は -1〜1/);
    assert.throws(() => api.playSfx('./bell.mp3', { volume: -1 }), /volume は 0 以上/);
    assert.throws(() => api.playSfx('./bell.mp3', { shared: true, loop: true }), /loop は自分の画面だけ/);
    assert.throws(() => api.playSfx(''), /名前かURL/);
  } finally { cleanup(); }
});

test('shared playSfx receiver plays spatially, with or without at', async () => {
  const { api, hooks, sources, levels, settle, cleanup } = await setupAudio();
  try {
    hooks.emit('multiplayer:event', 'audio:sfx',
      { name: './bell.mp3', gain: 0.5, rate: 1, at: [0, 1, -3] },
      { spatial: () => ({ gain: 0.4, pan: 0.3 }) });
    hooks.emit('multiplayer:event', 'audio:sfx', { name: './bell.mp3', gain: 1, rate: 1 }, {});
    hooks.emit('multiplayer:event', 'audio:sfx', { name: 42 }, {});
    await settle();
    assert.equal(sources.length, 2);
    assert.equal(levels[0].gain.value, 0.2);
    assert.equal(levels[1].gain.value, 1);
    // loop は自分の画面だけ繰り返す
    const rain = api.playSfx('./rain.mp3', { loop: true, volume: 0.3 });
    await settle();
    assert.equal(sources.at(-1).loop, true);
    rain.stop();
  } finally { cleanup(); }
});

test('a sound that is missing, broken or misspelled stays silent, is reported once and leaves the others playing', async () => {
  const { api, hooks, sources, settle, cleanup } = await setupAudio();
  const warned = [], warn = console.warn, fetched = [];
  console.warn = (...args) => warned.push(args.join(' '));
  globalThis.fetch = async (url) => {
    fetched.push(url);
    if (url.includes('offline')) throw new TypeError('Failed to fetch');
    return { ok: !url.includes('gone'), status: 404, arrayBuffer: async () => new ArrayBuffer(1) };
  };
  try {
    for (let i = 0; i < 3; i++) for (const name of ['/gone.mp3', '/offline.mp3', 'audio/clik']) {
      assert.equal(typeof api.playSfx(name).stop, 'function');
      api.playLoop(name).stop();
    }
    await settle();
    assert.equal(sources.length, 0);
    assert.equal(warned.length, 3);
    for (const part of ['audio/clik がありません', '/gone.mp3 を使用できません: HTTP 404', '/offline.mp3 を使用できません: Failed to fetch'])
      assert.equal(warned.filter((text) => text.includes(part)).length, 1, warned.join('\n'));
    hooks.emit('player:seated', { floor: true }, { x: 0, y: 0, z: 0 }); // the bundled sound is not installed here
    assert.equal(warned.length, 3);
    api.playSfx('/fine.mp3');
    await settle();
    assert.equal(sources.length, 1);

    // a participant cannot make this page fetch without end
    fetched.length = 0;
    for (let i = 0; i < 500; i++) hooks.emit('multiplayer:event', 'audio:sfx', { name: `/flood-${i}.mp3` });
    await settle();
    assert.equal(fetched.length, 64);
  } finally { console.warn = warn; cleanup(); }
});

test('a device that cannot start audio keeps running without sound', async () => {
  const listeners = {}, warned = [], warn = console.warn, realFetch = globalThis.fetch;
  globalThis.window = { addEventListener: (name, run) => { listeners[name] = run; } };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
  globalThis.AudioContext = class { constructor() { throw new Error('NotSupportedError'); } };
  console.warn = (...args) => warned.push(args[0]);
  try {
    const { createAudio } = await import('../src/audio.js');
    const audio = createAudio({ effects: { bell: { url: 'bell.mp3' } }, footsteps: ['step.mp3'] });
    for (let i = 0; i < 3; i++) listeners.pointerdown({ type: 'pointerdown', isTrusted: true });
    audio.playSfx('bell').stop();
    audio.playFootstep(1, 1);
    audio.playLoop('bell').stop();
    assert.equal(warned.length, 1);
  } finally {
    console.warn = warn;
    globalThis.fetch = realFetch;
    for (const name of ['window', 'localStorage', 'AudioContext']) delete globalThis[name];
  }
});

test('playSfx の stop(fade) は音量を下げてから止める', async () => {
  const { api, sources, levels, settle, cleanup } = await setupAudio();
  try {
    const handle = api.playSfx('./bell.mp3', { volume: 0.5 });
    await settle();
    let stopAt = null;
    sources[0].stop = (at) => { stopAt = at; };
    assert.equal(handle.stop(0.2), true);
    assert.equal(levels.at(-1).gain.value, 0);
    assert.equal(stopAt, 0.2);
    assert.equal(handle.stop(), false);
  } finally { cleanup(); }
});

test('物の見た目が鳴らす音は、距離に応じた音量で鳴り、参加者には送らない', async () => {
  const { hooks, sent, sources, levels, settle, cleanup } = await setupAudio();
  try {
    hooks.emit('object:sound', { sound: 'audio/click', at: { x: 0, y: 0, z: 0 }, spatial: { gain: 0.25, pan: 0 } });
    await settle();
    assert.equal(sent.length, 0);
    assert.equal(sources.filter(({ started }) => started).length, 1);
    const near = levels.at(-1).gain.value;
    hooks.emit('object:sound', { sound: 'audio/click', at: { x: 0, y: 0, z: 0 }, spatial: { gain: 1, pan: 0 } });
    await settle();
    assert.ok(Math.abs(levels.at(-1).gain.value - near * 4) < 1e-6);
  } finally { cleanup(); }
});

test('物が鳴らし続ける音は、1つだけ鳴らしたまま音量と高さを変え、聞こえなくなると止める', async () => {
  const { hooks, sources, levels, settle, cleanup } = await setupAudio();
  try {
    const object = {}, count = sources.length, spatial = { gain: 0.5, pan: 0 };
    const sound = (volume, rate) => hooks.emit('object:sound', { object, sound: 'audio/motor:9', spatial, loop: { volume, rate } });
    sound(1, 0.5);
    await settle();
    const [source] = sources.slice(count);
    source.playbackRate.setTargetAtTime = (v) => { source.playbackRate.value = v; };
    assert.deepEqual([source.loop, source.playbackRate.value, levels.at(-1).gain.value], [true, 0.5, 0.5]);
    sound(0.4, 1.5);
    await settle();
    assert.deepEqual([sources.length - count, source.playbackRate.value, levels.at(-1).gain.value], [1, 1.5, 0.2]);
    sound(0, 1);
    assert.equal(source.stopped, 1);
    sound(1, 1);
    await settle();
    assert.equal(sources.length - count, 2);
  } finally { cleanup(); }
});
