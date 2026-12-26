// グランドピアノの音。外部アセットなしで、弦の倍音列（非調和性・複数弦の
// うなり・二段の減衰つき）と、打鍵で鳴る響板とフェルトの音から合成する。
// 決まった旋律と、MIDI/PCキーボードで直接弾くときの1音ずつの音の
// 両方を、同じ合成で作る。data URL は初めて必要になったときに作る
// （import しただけで合成しない）。
import { PIANO_MELODY } from './keys.js';

export const PIANO_DURATION_SECONDS = 7;
export const PIANO_SAMPLE_RATE = 32000;
export const midiToHz = (midi) => 440 * 2 ** ((midi - 69) / 12);
// 打鍵直後の減衰の時定数。低音ほど長く、高音ほど短い。
export const pianoDecaySeconds = (midi) =>
  Math.max(0.16, Math.min(2.8, 2.2 * (midiToHz(midi) / 110) ** -0.6));

function encodeWav(samples, rate) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const tag = (offset, value) => {
    for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i);
  };
  tag(0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767);
    bytes[44 + i * 2] = value;
    bytes[45 + i * 2] = value >> 8;
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return 'data:audio/wav;base64,' + btoa(binary);
}

function peakOf(samples) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  return peak;
}

// 弦の非調和性。低音の巻線と高音の短い弦で大きく、中低音で小さい。
export const pianoInharmonicity = (midi) =>
  Math.exp(0.0926 * midi - 13.64) + Math.exp(-0.0847 * midi - 5.82);

// 再現できる乱数（0〜1）。同じ音はいつも同じ波形になる。
function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// 減衰する正弦波を足し込む。sin を毎回計算せず、漸化式で求める。
// 聞こえない大きさになったら打ち切る。
function addPartial(samples, rate, start, end, frequency, amplitude, decay) {
  const step = 2 * Math.PI * frequency / rate;
  const damping = Math.exp(-1 / (rate * decay));
  const a = 2 * damping * Math.cos(step);
  const b = -damping * damping;
  let before = 0;
  let current = amplitude * damping * Math.sin(step);
  const audible = Math.max(0, Math.log(Math.abs(amplitude) / 0.0004)) * decay;
  const last = Math.min(end, start + Math.ceil(audible * rate));
  for (let i = start + 1; i < last; i++) {
    samples[i] += current;
    const next = a * current + b * before;
    before = current;
    current = next;
  }
}

// 1音分の弦の振動を samples の start 位置から足し込む。
// strength（0〜1）は打鍵の強さ。強いほどハンマーが硬く働き、高い倍音が増える。
function addPianoTone(samples, rate, midi, start, gain, strength, seed) {
  const random = createRandom(seed);
  const f0 = midiToHz(midi);
  const decay = pianoDecaySeconds(midi);
  const inharmonicity = pianoInharmonicity(midi);
  const length = Math.min(samples.length - start, Math.round(rate * pianoNoteDurationSeconds(midi)));
  if (length <= 0) return;
  const tone = new Float32Array(length);
  // ハンマーのフェルトが高い成分を抑える境目。高音の鍵ほど硬い。
  const brightness = (650 + 1500 * strength) * (1 + Math.max(0, midi - 48) * 0.022);
  const partials = [];
  let power = 0;
  for (let n = 1; n <= 48; n++) {
    const frequency = n * f0 * Math.sqrt((1 + inharmonicity * n * n) / (1 + inharmonicity));
    if (frequency > Math.min(11000, rate * 0.45)) break;
    // 弦長の約1/8を打つため、8次付近の倍音が弱い。
    const strike = 0.08 + Math.abs(Math.sin(Math.PI * n * 0.122));
    // 響板は低い周波数を放射しにくい。
    const radiation = frequency * frequency / (frequency * frequency + 85 * 85);
    const amplitude = strike * radiation * Math.exp(-frequency / brightness) / n ** 0.55 *
      (0.8 + 0.4 * random());
    power += amplitude * amplitude;
    if (amplitude > 0.002) partials.push({ n, frequency, amplitude });
  }
  const level = 0.5 / Math.sqrt(power);
  for (const { n, frequency, amplitude } of partials) {
    const fast = decay / (1 + 0.1 * (n - 1) + (frequency / 4500) ** 2);
    const signed = amplitude * level * (random() < 0.5 ? -1 : 1);
    // 1音に張られた複数の弦のわずかなずれ。はじめに速く減衰し、
    // 弱い余韻が長く残る二段の減衰と、ゆるやかなうなりになる。
    const detune = 2 ** ((0.25 + 0.45 * random()) / 1200);
    addPartial(tone, rate, 0, length, frequency, signed * 0.8, fast);
    if (midi >= 32)
      addPartial(tone, rate, 0, length, frequency * detune, signed * 0.2, fast * 3.2);
    else addPartial(tone, rate, 0, length, frequency, signed * 0.2, fast * 2);
  }
  // 打鍵で響板と鍵盤が鳴る低い音。
  const knock = (0.035 + 0.05 * strength) * Math.min(1.6, 0.7 + Math.max(0, midi - 48) * 0.02);
  for (const [frequency, amplitude, seconds] of [
    [98, 1, 0.05], [173, 0.8, 0.04], [262, 0.6, 0.03], [421, 0.5, 0.022], [690, 0.3, 0.015]
  ]) addPartial(tone, rate, 0, length, frequency * (0.96 + 0.08 * random()), amplitude * knock, seconds);
  // フェルトが弦に当たる音。高い成分を落とした短いノイズ。
  const smoothing = 1 - Math.exp(-2 * Math.PI * (1200 + 1800 * strength) / rate);
  const feltLength = Math.min(length, Math.round(rate * 0.04));
  let felt = 0;
  for (let i = 0; i < feltLength; i++) {
    felt += (random() * 2 - 1 - felt) * smoothing;
    tone[i] += felt * knock * 1.2 * Math.exp(-i / (rate * 0.007));
  }
  // 低音ほどハンマーが弦に触れている時間が長く、立ち上がりがゆるやか。
  const attack = rate * Math.max(0.0008, 0.0035 - Math.max(0, midi - 36) * 0.00005) *
    (1.3 - 0.5 * strength);
  const release = rate * 0.12;
  for (let i = 0; i < length; i++) {
    const rise = i < attack ? 0.5 - 0.5 * Math.cos(Math.PI * i / attack) : 1;
    const fall = Math.min(1, (length - i) / release);
    samples[start + i] += tone[i] * rise * fall * gain;
  }
}

// 旋律全体の音。melody は { midi, at, gain } の配列。
export function createPianoMelodyUrl(melody = PIANO_MELODY, durationSeconds = PIANO_DURATION_SECONDS) {
  const rate = PIANO_SAMPLE_RATE;
  const length = Math.round(rate * durationSeconds);
  const samples = new Float32Array(length);
  for (const [index, note] of melody.entries()) {
    const gain = note.gain ?? 0.4;
    addPianoTone(samples, rate, note.midi, Math.round(note.at * rate), gain,
      Math.min(1, 0.25 + gain * 0.8), 104729 + index * 7919);
  }
  const peak = peakOf(samples);
  const scale = peak > 0 ? 0.68 / peak : 1;
  for (let i = 0; i < length; i++) {
    const tail = Math.min(1, (durationSeconds - i / rate) / 0.25);
    samples[i] *= scale * tail;
  }
  return encodeWav(samples, rate);
}

const melodyUrlCache = new WeakMap();
export function pianoMelodyUrl(melody = PIANO_MELODY) {
  if (!melodyUrlCache.has(melody)) melodyUrlCache.set(melody, createPianoMelodyUrl(melody));
  return melodyUrlCache.get(melody);
}

// 直接弾くときの1音。音高と打鍵の強さの段階ごとに作ってキャッシュする。
// 長さは減衰に合わせ、終わりは短くフェードしてクリックを防ぐ。
const noteUrlCache = new Map();
export function pianoNoteDurationSeconds(midi) {
  return Math.min(6, Math.max(1.2, pianoDecaySeconds(midi) * 4));
}
// ベロシティを音色の3段階（弱・中・強）へ分ける。音量は pianoVelocityVolume で変える。
const VELOCITY_LAYERS = [40, 80, 115];
const velocityLayer = (velocity) => (velocity < 60 ? 0 : velocity < 100 ? 1 : 2);
export function createPianoNoteUrl(midi, velocity = 80) {
  const rate = PIANO_SAMPLE_RATE;
  const samples = new Float32Array(Math.round(rate * pianoNoteDurationSeconds(midi)));
  addPianoTone(samples, rate, midi, 0, 1, Math.max(1, Math.min(127, velocity)) / 127, 104729 + midi * 7919);
  const peak = peakOf(samples);
  const scale = peak > 0 ? 0.72 / peak : 1;
  for (let i = 0; i < samples.length; i++) samples[i] *= scale;
  return encodeWav(samples, rate);
}
export function pianoNoteUrl(midi, velocity = 80) {
  const note = Math.round(midi);
  const layer = velocityLayer(velocity);
  const key = note * VELOCITY_LAYERS.length + layer;
  if (!noteUrlCache.has(key)) noteUrlCache.set(key, createPianoNoteUrl(note, VELOCITY_LAYERS[layer]));
  return noteUrlCache.get(key);
}
// ベロシティ（1..127）を再生音量へ。弱打でも聞こえ、強打でも割れない。
export function pianoVelocityVolume(velocity) {
  const v = Math.max(1, Math.min(127, velocity)) / 127;
  return 0.1 + 0.55 * v ** 1.5;
}
