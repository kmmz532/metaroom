// グランドピアノの音。外部アセットなしで、弦の倍音列
// （わずかな非調和性つき）とハンマーの打撃ノイズから合成する。
// 決まった旋律と、MIDI/PCキーボードで直接弾くときの1音ずつの音の
// 両方を、同じ合成で作る。data URL は初めて必要になったときに作る
// （import しただけで合成しない）。
import { PIANO_MELODY } from './keys.js';

export const PIANO_DURATION_SECONDS = 7;
export const PIANO_SAMPLE_RATE = 22050;
export const midiToHz = (midi) => 440 * 2 ** ((midi - 69) / 12);
// 低音ほど長く、高音ほど短く減衰する。
export const pianoDecaySeconds = (midi) =>
  Math.max(0.7, Math.min(3.2, 2.6 - (midi - 41) * 0.035));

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
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return 'data:audio/wav;base64,' + btoa(binary);
}

// 1音分の弦の振動を samples の start 位置から足し込む。
function addPianoTone(samples, rate, midi, start, gain, seedState) {
  const f0 = midiToHz(midi);
  const decay = pianoDecaySeconds(midi);
  const noteLength = Math.min(samples.length - start, Math.round(rate * decay * 2.2));
  for (let i = 0; i < noteLength; i++) {
    const t = i / rate;
    const attack = Math.min(1, t / 0.004);
    let tone = 0;
    for (let harmonic = 1; harmonic <= 6; harmonic++) {
      // 弦の非調和性: 高い倍音ほどわずかに高くなる。
      const freq = harmonic * f0 * Math.sqrt(1 + 0.0004 * harmonic * harmonic);
      if (freq > rate / 2 - 200) break;
      tone += Math.sin(2 * Math.PI * freq * t) / harmonic ** 1.6 *
        Math.exp(-t / (decay / (1 + harmonic * 0.55)));
    }
    seedState.seed = (Math.imul(seedState.seed, 1664525) + 1013904223) >>> 0;
    const hammer = (seedState.seed / 2147483648 - 1) * 0.12 * Math.exp(-t / 0.008);
    samples[start + i] += (tone * 0.5 + hammer) * gain * attack;
  }
}

// 旋律全体の音。melody は { midi, at, gain } の配列。
export function createPianoMelodyUrl(melody = PIANO_MELODY, durationSeconds = PIANO_DURATION_SECONDS) {
  const rate = PIANO_SAMPLE_RATE;
  const length = Math.round(rate * durationSeconds);
  const samples = new Float32Array(length);
  const seedState = { seed: 104729 };
  for (const note of melody)
    addPianoTone(samples, rate, note.midi, Math.round(note.at * rate), note.gain ?? 0.4, seedState);
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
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

// 直接弾くときの1音。音高ごとに作ってキャッシュする。
// 長さは減衰に合わせ、終わりは短くフェードしてクリックを防ぐ。
const noteUrlCache = new Map();
export function pianoNoteDurationSeconds(midi) {
  return Math.min(4.5, pianoDecaySeconds(midi) * 2.2);
}
export function createPianoNoteUrl(midi) {
  const rate = PIANO_SAMPLE_RATE;
  const seconds = pianoNoteDurationSeconds(midi);
  const samples = new Float32Array(Math.round(rate * seconds));
  addPianoTone(samples, rate, midi, 0, 0.9, { seed: 104729 + midi * 7919 });
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  const scale = peak > 0 ? 0.72 / peak : 1;
  for (let i = 0; i < samples.length; i++) {
    const tail = Math.min(1, (seconds - i / rate) / 0.08);
    samples[i] *= scale * tail;
  }
  return encodeWav(samples, rate);
}
export function pianoNoteUrl(midi) {
  const key = Math.round(midi);
  if (!noteUrlCache.has(key)) noteUrlCache.set(key, createPianoNoteUrl(key));
  return noteUrlCache.get(key);
}
// ベロシティ（1..127）を再生音量へ。弱打でも聞こえ、強打でも割れない。
export function pianoVelocityVolume(velocity) {
  const v = Math.max(1, Math.min(127, velocity)) / 127;
  return 0.1 + 0.55 * v ** 1.5;
}
