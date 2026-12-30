// 効果音と足音の再生。音声ファイルは最初のユーザー操作のあとにデコードする（ブラウザは操作まで再生できないため）
//
//   createAudio({ effects, footsteps, volumeKey })
//     effects: { 名前: { url, gain } }（playSfx(名前) で鳴らす）
//     footsteps: 足音の URL の配列（順に変えながら鳴らす）。床ごとに分ける場合は { default: [...], grass: [...] }
//     volumeKey: 全体の音量を保存する名前（prefs.js）
//   playLoop(name, { gain, pan, rate, fade }): 繰り返し再生する。rate は再生の速さ（高さも変わる）。戻り値の set({ gain, pan, rate }) で変更し、stop(fade) で止める（fade は秒）
//   addEffect(name, { url, data, gain }): 効果音を後から加える（同じ名前があれば何もしない）。data は音声ファイルの中身（ArrayBuffer）
//   dispose(): 鳴っている音を止め、操作の監視と AudioContext を解放する
import { loadPref, savePref } from './prefs.js';

// Safari treats Web Audio as ambient unless the page declares media playback.
export function configureAudioSession(navigatorObject = globalThis.navigator, type = 'playback') {
  try {
    const session = navigatorObject?.audioSession;
    if (session && session.type !== type) session.type = type;
  } catch { /* Unsupported or restricted browser: retain normal Web Audio. */ }
}

export function createAudio({ effects = {}, footsteps = [], volumeKey = 'volume', audioSessionType = 'playback' } = {}) {
  // Declare playback before the first gesture can construct the audio context.
  configureAudioSession(globalThis.navigator, audioSessionType);
  const steps = Array.isArray(footsteps) ? { default: footsteps } : footsteps;
  const urls = new Map([
    ...Object.entries(effects).map(([name, e]) => [name, e.url]),
    ...Object.entries(steps).flatMap(([surface, list]) => list.map((url, i) => [`footstep-${surface}-${i}`, url]))
  ]);
  // 使えない音は鳴らさずに続け、理由を1つの音につき1度だけ知らせる
  const unusable = (name, reason) => {
    console.warn(`[metaroom] 音 ${name} を使用できません: ${reason?.message ?? reason}`);
    return null;
  };
  const fetchRecording = (name, url) =>
    Promise.resolve()
      .then(() => fetch(url))
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .catch((error) => unusable(name, error));
  const recordings = new Map([...urls].map(([name, url]) => [name, fetchRecording(name, url)]));
  const gains = new Map(Object.entries(effects).map(([name, e]) => [name, e.gain ?? 1]));
  const buffers = new Map();
  const loops = new Set();
  const decode = (name, recording) =>
    recording.then((data) => (data && !unavailable ? context.decodeAudioData(data) : null))
      .catch((error) => (unavailable ? null : unusable(name, error)));
  let context = null;
  let volume = loadPref(volumeKey, 1, (v) => v >= 0 && v <= 1, { share: 'volume' });
  const lastFootstep = {};
  let primed = false;
  let disposed = false;
  let resumePending = null;
  let unavailable = false; // 音声機能を開始できない端末と、破棄した後は、音なしで続ける

  function getContext() {
    if (!context) {
      configureAudioSession(globalThis.navigator, audioSessionType);
      context = new AudioContext();
      for (const [name, recording] of recordings) buffers.set(name, decode(name, recording));
    }
    return context;
  }
  // タッチでは指を離すまで再生が許可されない。着信などで止まった後も戻せるよう、操作のたびに確かめる
  const unlock = (event) => {
    if(event?.isTrusted===false)return;
    configureAudioSession(globalThis.navigator, audioSessionType);
    if (unavailable) return;
    let ctx;
    try {
      ctx = getContext();
    } catch (error) {
      unavailable = true;
      console.warn('[metaroom] 音声を開始できません', error);
      return;
    }
    // Touch presses can start walking before Safari grants activation on release.
    // Start a silent sample synchronously in the first eligible gesture, not
    // in a fetch/decode callback (which no longer has user activation).
    const eligible = event && !(event.type==='touchstart'||event.type==='pointerdown'&&event.pointerType==='touch');
    if(eligible && !primed && ctx.createBuffer){
      try {
        const source=ctx.createBufferSource();
        source.buffer=ctx.createBuffer(1,1,ctx.sampleRate||44100);
        source.connect(ctx.destination);
        source.onended=()=>source.disconnect();
        source.start();
        primed=true;
      } catch { /* Retry at the next activation. */ }
    }
    if(ctx.state!=='running'){
      // A resume requested on touch-down may remain pending until touch-up.
      // Always retry inside a real activation instead of sharing that promise.
      const pending=ctx.resume().catch(()=>{});
      resumePending=pending;
      void pending.then(()=>{if(resumePending===pending)resumePending=null;});
    }
    for (const loop of loops) loop.begin();
  };
  const UNLOCK_EVENTS = ['touchstart','pointerdown','pointerup','touchend','click','keydown'];
  for (const event of UNLOCK_EVENTS) window.addEventListener(event, unlock, { capture: true, passive: true });

  // An interruption may end without another tap. Do not create a new context on return.
  const recover = () => {
    if (!context || globalThis.document?.visibilityState === 'hidden') return;
    unlock();
  };
  globalThis.document?.addEventListener('visibilitychange', recover);
  window.addEventListener('pageshow', recover);

  function play(name, { gain, delay = 0, pan = 0, rate = 1, maxWait = 0.25 }) {
    let stopped = false;
    let source = null;
    let level = null;
    const handle = {
      // fade: 消えるまでの秒数。省略するとその場で止める
      stop(fade = 0) {
        if (stopped) return false;
        stopped = true;
        try {
          if (source && fade > 0) {
            level.gain.setTargetAtTime(0, context.currentTime, fade / 5);
            source.stop(context.currentTime + fade);
          } else source?.stop();
        } catch { /* 鳴り終わっていたら何もしない */ }
        return true;
      }
    };
    if (!context || unavailable || volume <= 0) return handle;
    const when = context.currentTime + delay;
    const expires = performance.now() + (delay + maxWait) * 1000;
    const pending=resumePending;
    void buffers.get(name)?.then(async (buffer) => {
      if(!buffer)return;
      if(context.state!=='running'&&pending)await pending;
      // Do not replay a backlog of footsteps after a delayed unlock.
      if(stopped||context.state!=='running'||performance.now()>expires||volume<=0)return;
      source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      level = context.createGain();
      level.gain.value = gain * volume;
      source.connect(level);
      if (pan && context.createStereoPanner) {
        const panner = context.createStereoPanner();
        panner.pan.value = pan;
        level.connect(panner).connect(context.destination);
      } else level.connect(context.destination);
      source.start(Math.max(when, context.currentTime));
    });
    return handle;
  }

  function playLoop(name, { gain = 1, pan = 0, rate = 1, fade = 0.5 } = {}) {
    const wanted = { gain, pan, rate };
    let source = null;
    let level = null;
    let panner = null;
    let loading = false;
    let stopped = false;
    const apply = (time) => {
      if (!source) return;
      level.gain.setTargetAtTime(wanted.gain * (gains.get(name) ?? 1) * volume, context.currentTime, time);
      panner?.pan.setTargetAtTime(Math.max(-1, Math.min(1, wanted.pan)), context.currentTime, 0.05);
    };
    // 最初の操作の前に呼ばれたときは、操作の後の set で始める
    const begin = () => {
      if (loading || stopped || !context || unavailable || !buffers.has(name)) return;
      loading = true;
      void buffers.get(name).then((buffer) => {
        if (!buffer || stopped) return;
        source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        if (wanted.rate !== 1) source.playbackRate.value = wanted.rate;
        level = context.createGain();
        level.gain.value = 0;
        source.connect(level);
        if (context.createStereoPanner) {
          panner = context.createStereoPanner();
          level.connect(panner).connect(context.destination);
        } else level.connect(context.destination);
        source.start();
        apply(fade / 3);
      });
    };
    const handle = {
      set(next) {
        if (stopped) return;
        const changed = (next.gain ?? wanted.gain) !== wanted.gain || (next.pan ?? wanted.pan) !== wanted.pan;
        const turned = (next.rate ?? wanted.rate) !== wanted.rate;
        Object.assign(wanted, next);
        if (turned) source?.playbackRate.setTargetAtTime(wanted.rate, context.currentTime, 0.04);
        begin();
        if (changed) apply(0.12);
      },
      begin,
      refresh: () => apply(0.03),
      stop(time = 0.3) {
        if (stopped) return;
        stopped = true;
        loops.delete(handle);
        if (!source) return;
        level.gain.cancelScheduledValues(context.currentTime);
        level.gain.setTargetAtTime(0, context.currentTime, Math.max(0.01, time / 4));
        source.onended = () => (panner ?? level).disconnect();
        source.stop(context.currentTime + time);
      }
    };
    loops.add(handle);
    begin();
    return handle;
  }

  function dispose() {
    if (disposed) return false;
    disposed = unavailable = true;
    for (const event of UNLOCK_EVENTS) window.removeEventListener(event, unlock, { capture: true });
    globalThis.document?.removeEventListener('visibilitychange', recover);
    window.removeEventListener('pageshow', recover);
    for (const loop of [...loops]) loop.stop(0);
    void context?.close?.().catch(() => {});
    return true;
  }

  return {
    dispose,
    playTone({ frequency = 440, type = 'sine', duration = 0.2, gain = 0.1 } = {}) {
      if (!context || context.state !== 'running' || volume <= 0 ||
          !Number.isFinite(frequency) || frequency <= 0 ||
          !Number.isFinite(duration) || duration <= 0 ||
          !Number.isFinite(gain) || gain <= 0 ||
          !['sine', 'square', 'triangle', 'sawtooth'].includes(type)) return;
      const now = context.currentTime;
      const length = Math.min(duration, 30);
      const oscillator = context.createOscillator();
      const level = context.createGain();
      oscillator.type = type;
      oscillator.frequency.value = frequency;
      level.gain.setValueAtTime(0, now);
      level.gain.linearRampToValueAtTime(Math.min(gain, 1) * volume, now + Math.min(0.03, length / 3));
      level.gain.linearRampToValueAtTime(0, now + length);
      oscillator.connect(level);
      level.connect(context.destination);
      oscillator.onended = () => { oscillator.disconnect(); level.disconnect(); };
      oscillator.start(now);
      oscillator.stop(now + length);
      return { stop() { try { oscillator.stop(); } catch { /* already stopped */ } }, get ended() { return context.currentTime >= now + length; } };
    },
    volume: () => volume,
    playLoop,
    setVolume(value) {
      volume = value;
      for (const loop of loops) loop.refresh();
      savePref(volumeKey, value);
    },
    // spatial: 聞く人に対する音量と左右（{ gain, pan }）。離れた場所の音に使用する
    addEffect(name, { url, data, gain = 1 }) {
      if (recordings.has(name) || !(url || data)) return;
      const recording = data ? Promise.resolve(data) : fetchRecording(name, url);
      recordings.set(name, recording);
      gains.set(name, gain);
      if (context) buffers.set(name, decode(name, recording));
    },
    hasEffect: (name) => gains.has(name),
    // 戻り値の stop() で鳴らす前・鳴っている最中どちらでも止められる
    playSfx(name, delay = 0, { gain: level = 1, pan = 0, rate = 1, maxWait } = {}) {
      const gain = gains.get(name);
      if (gain === undefined || level <= 0) return { stop: () => false };
      return play(name, { gain: gain * level, delay, pan, rate, maxWait });
    },
    // runAmt: 走っている度合い（0〜1）。side: -1 で左足、1 で右足
    // surface: 床の種類。その足音がなければ default を鳴らす
    playFootstep(runAmt, side, { gain = 1, pan = 0, surface } = {}) {
      const kind = Object.hasOwn(steps, surface ?? '') && steps[surface].length ? surface : 'default';
      const count = steps[kind]?.length ?? 0;
      if (gain <= 0 || count === 0) return;
      const last = lastFootstep[kind];
      lastFootstep[kind] = last === undefined ? Math.floor(Math.random() * count)
        : (last + 1 + Math.floor(Math.random() * (count - 1))) % count;
      play(`footstep-${kind}-${lastFootstep[kind]}`, {
        gain: gain * (0.28 + 0.23 * runAmt) * (0.88 + Math.random() * 0.24),
        pan: Math.max(-1, Math.min(1, pan + side * 0.15)),
        rate: 0.94 + 0.13 * runAmt + Math.random() * 0.09
      });
    }
  };
}
