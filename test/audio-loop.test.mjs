import assert from 'node:assert/strict';
import test from 'node:test';

const param = () => ({ value: 0, target: null, setTargetAtTime(v) { this.target = v; }, cancelScheduledValues() {} });
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test('a loop starts after unlocking, follows level and volume, and stops once', async () => {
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
    createGain() { const n = node({ gain: param() }); levels.push(n); return n; }
    createStereoPanner() { return node({ pan: param() }); }
    createBufferSource() { const n = node({ started: 0, stopped: 0, start() { n.started++; }, stop() { n.stopped++; } }); sources.push(n); return n; }
  };
  try {
    const { createAudio } = await import('../src/audio.js');
    const audio = createAudio();
    audio.addEffect('bed', { url: 'bed.mp3' });
    const loop = audio.playLoop('bed', { gain: 0.5 });
    await settle();
    assert.equal(sources.length, 0);
    listeners.pointerdown();
    // Unlock starts queued loops even before the caller updates them.
    await settle();
    assert.equal(sources.length, 1);
    loop.set({ gain: 0.5 });
    await settle();
    assert.equal(sources.length, 1);
    assert.equal(sources[0].loop, true);
    assert.equal(levels[0].gain.target, 0.5);
    audio.setVolume(0.5);
    assert.equal(levels[0].gain.target, 0.25);
    loop.stop();
    loop.stop();
    audio.setVolume(1);
    assert.equal(levels[0].gain.target, 0);
    assert.equal(sources[0].stopped, 1);
    // Stopping before the recording is ready must not leave a sound running.
    audio.playLoop('bed').stop();
    await settle();
    assert.equal(sources.length, 1);
  } finally {
    globalThis.fetch = realFetch;
    for (const name of ['window', 'localStorage', 'AudioContext']) delete globalThis[name];
  }
});

test('media session configuration is safe on unsupported browsers and can be restored', async () => {
  const { configureAudioSession } = await import('../src/audio.js');
  const nav = { audioSession: { type: 'auto' } };
  configureAudioSession(nav);
  assert.equal(nav.audioSession.type, 'playback');
  nav.audioSession.type = 'ambient';
  configureAudioSession(nav);
  assert.equal(nav.audioSession.type, 'playback');
  configureAudioSession(nav, 'ambient');
  assert.equal(nav.audioSession.type, 'ambient');
  assert.doesNotThrow(() => configureAudioSession({}));
  assert.doesNotThrow(() => configureAudioSession({ audioSession: Object.freeze({ type: 'auto' }) }));
});

test('first touch release primes audio and unlocks footsteps without a door action', async () => {
  const oldFetch=globalThis.fetch,oldWindow=globalThis.window,oldAudio=globalThis.AudioContext,oldStorage=globalThis.localStorage;
  const listeners={},sources=[],attempts=[];
  let permitted=false,ctx;
  globalThis.window={addEventListener:(name,fn)=>{listeners[name]=fn;}};
  globalThis.localStorage={getItem:()=>null,setItem(){}};
  globalThis.fetch=async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(1)});
  const node=extra=>({connect:to=>to,disconnect(){},...extra});
  globalThis.AudioContext=class{
    constructor(){ctx=this;}
    state='suspended';currentTime=0;sampleRate=44100;destination={};
    resume(){attempts.push(permitted);if(permitted){this.state='running';return Promise.resolve();}return new Promise(()=>{});}
    createBuffer(){return {silent:true};}
    decodeAudioData=async()=>({silent:false});
    createBufferSource(){const n=node({playbackRate:param(),start(){sources.push(n.buffer);}});return n;}
    createGain(){return node({gain:param()});}
  };
  try{
    const {createAudio}=await import('../src/audio.js');
    const audio=createAudio({footsteps:['foot.mp3']});
    listeners.pointerdown({type:'pointerdown',pointerType:'touch',isTrusted:true});
    assert.equal(ctx.state,'suspended');
    assert.equal(sources.length,0);
    permitted=true;
    listeners.touchend({type:'touchend',isTrusted:true});
    assert.equal(ctx.state,'running');
    assert.equal(sources[0].silent,true);
    audio.playFootstep(0,1);
    await settle();
    assert.ok(sources.some(s=>s.silent===false));
    assert.deepEqual(attempts,[false,true]);
  }finally{
    globalThis.fetch=oldFetch;globalThis.window=oldWindow;globalThis.AudioContext=oldAudio;globalThis.localStorage=oldStorage;
  }
});

test('破棄すると、操作の監視を外し、鳴っている音とAudioContextを止める', async () => {
  const listeners = new Map();
  const target = {
    addEventListener: (name, run) => listeners.set(name, run),
    removeEventListener: (name, run) => { if (listeners.get(name) === run) listeners.delete(name); }
  };
  const sources = [];
  let closed = 0;
  const node = (extra) => ({ connect: (to) => to, disconnect() {}, ...extra });
  const old = Object.fromEntries(['window', 'document', 'localStorage', 'fetch', 'AudioContext'].map((name) => [name, globalThis[name]]));
  Object.assign(globalThis, {
    window: target,
    document: target,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) }),
    AudioContext: class {
      state = 'running';
      currentTime = 0;
      destination = {};
      decodeAudioData = async () => ({});
      createGain() { return node({ gain: param() }); }
      createBufferSource() { const n = node({ stopped: 0, start() {}, stop() { n.stopped++; } }); sources.push(n); return n; }
      async close() { closed++; }
    }
  });
  try {
    const { createAudio } = await import('../src/audio.js');
    const audio = createAudio();
    audio.addEffect('bed', { url: 'bed.mp3' });
    listeners.get('pointerdown')();
    audio.playLoop('bed');
    await settle();
    assert.equal(sources.length, 1);
    assert.equal(audio.dispose(), true);
    assert.equal(audio.dispose(), false);
    assert.equal(listeners.size, 0);
    assert.equal(sources[0].stopped, 1);
    assert.equal(closed, 1);
    audio.playSfx('bed');
    audio.playLoop('bed');
    await settle();
    assert.equal(sources.length, 1);
  } finally {
    for (const [name, value] of Object.entries(old)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});
