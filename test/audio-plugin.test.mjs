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
