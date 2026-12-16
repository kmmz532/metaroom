// 効果音と足音の再生。音声ファイルは最初のユーザー操作のあとにデコードする（ブラウザは操作まで再生できないため）
//
//   createAudio({ effects, footsteps, volumeKey })
//     effects: { 名前: { url, gain } }（playSfx(名前) で鳴らす）
//     footsteps: 足音の URL の配列（順に変えながら鳴らす）
//     volumeKey: 全体の音量を保存する名前（prefs.js）
//   addEffect(name, { url, gain }): 効果音を後から加える（同じ名前があれば何もしない）
import { loadPref, savePref } from './prefs.js';

export function createAudio({ effects = {}, footsteps = [], volumeKey = 'volume' } = {}) {
  const urls = new Map([
    ...Object.entries(effects).map(([name, e]) => [name, e.url]),
    ...footsteps.map((url, i) => [`footstep-${i}`, url])
  ]);
  const fetchRecording = (url) =>
    fetch(url)
      .then((response) => (response.ok ? response.arrayBuffer() : null))
      .catch(() => null);
  const recordings = new Map([...urls].map(([name, url]) => [name, fetchRecording(url)]));
  const gains = new Map(Object.entries(effects).map(([name, e]) => [name, e.gain ?? 1]));
  const buffers = new Map();
  const decode = (recording) =>
    recording.then((data) => (data ? context.decodeAudioData(data) : null)).catch(() => null);
  let context = null;
  let volume = loadPref(volumeKey, 1, (v) => v >= 0 && v <= 1);
  let lastFootstep = -1;

  function getContext() {
    if (!context) {
      context = new AudioContext();
      for (const [name, recording] of recordings) buffers.set(name, decode(recording));
    }
    return context;
  }
  // タッチでは指を離すまで再生が許可されない。着信などで止まった後も戻せるよう、操作のたびに確かめる
  const unlock = () => {
    const ctx = getContext();
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  };
  for (const event of ['pointerdown', 'pointerup', 'touchend', 'keydown'])
    window.addEventListener(event, unlock, { capture: true, passive: true });

  function play(name, { gain, delay = 0, pan = 0, rate = 1 }) {
    if (!context || volume <= 0) return;
    const when = context.currentTime + delay;
    void buffers.get(name)?.then((buffer) => {
      if (!buffer || context.state !== 'running') return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      const level = context.createGain();
      level.gain.value = gain * volume;
      source.connect(level);
      if (pan && context.createStereoPanner) {
        const panner = context.createStereoPanner();
        panner.pan.value = pan;
        level.connect(panner).connect(context.destination);
      } else level.connect(context.destination);
      source.start(Math.max(when, context.currentTime));
    });
  }

  return {
    volume: () => volume,
    setVolume(value) {
      volume = value;
      savePref(volumeKey, value);
    },
    // spatial: 聞く人に対する音量と左右（{ gain, pan }）。離れた場所の音に使用する
    addEffect(name, { url, gain = 1 }) {
      if (recordings.has(name) || !url) return;
      const recording = fetchRecording(url);
      recordings.set(name, recording);
      gains.set(name, gain);
      if (context) buffers.set(name, decode(recording));
    },
    playSfx(name, delay = 0, { gain: level = 1, pan = 0 } = {}) {
      const gain = gains.get(name);
      if (gain !== undefined && level > 0) play(name, { gain: gain * level, delay, pan });
    },
    // runAmt: 走っている度合い（0〜1）。side: -1 で左足、1 で右足
    playFootstep(runAmt, side, { gain = 1, pan = 0 } = {}) {
      if (gain <= 0 || footsteps.length === 0) return;
      if (lastFootstep < 0) lastFootstep = Math.floor(Math.random() * footsteps.length);
      else lastFootstep = (lastFootstep + 1 + Math.floor(Math.random() * (footsteps.length - 1))) % footsteps.length;
      play(`footstep-${lastFootstep}`, {
        gain: gain * (0.28 + 0.23 * runAmt) * (0.88 + Math.random() * 0.24),
        pan: Math.max(-1, Math.min(1, pan + side * 0.15)),
        rate: 0.94 + 0.13 * runAmt + Math.random() * 0.09
      });
    }
  };
}
