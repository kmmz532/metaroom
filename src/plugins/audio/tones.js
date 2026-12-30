// 内蔵の効果音。素材を配布せず、使用するときに波形を計算してWAVにする。
// 音の要素: { at: 開始（秒）, length, from, to: 高さ（Hz）, gain, shape: 'sine' | 'square' | 'noise' }
// noise の from・to は、残す音の高さの上限
const RATE = 22050;
const TONES = {
  // スイッチ・レバー
  'audio/switch': [{ length: 0.03, from: 3500, gain: 0.7, shape: 'noise' }, { at: 0.05, length: 0.05, from: 1400, gain: 0.8, shape: 'noise' }],
  // 正解・達成
  'audio/success': [{ length: 0.25, from: 660, gain: 0.35 }, { at: 0.13, length: 0.5, from: 990, gain: 0.35 }],
  // 間違い・使用できない
  'audio/error': [{ length: 0.13, from: 190, gain: 0.2, shape: 'square' }, { at: 0.17, length: 0.22, from: 150, gain: 0.2, shape: 'square' }],
  // 解錠
  'audio/unlock': [{ length: 0.04, from: 4000, gain: 0.7, shape: 'noise' }, { at: 0.12, length: 0.1, from: 900, gain: 0.9, shape: 'noise' }, { at: 0.12, length: 0.08, from: 160, to: 90, gain: 0.4 }],
  // 重い扉・シャッター
  'audio/door': [{ length: 0.9, from: 500, to: 250, gain: 0.6, shape: 'noise' }, { at: 0.8, length: 0.25, from: 90, to: 50, gain: 0.6 }],
  // 呼び鈴・放送の合図
  'audio/chime': [{ length: 0.9, from: 784, gain: 0.35 }, { at: 0.4, length: 1.3, from: 622, gain: 0.35 }],
  // 車輪がレールの継ぎ目を越える音
  'audio/clack': [0, 0.13].flatMap((at) => [{ at, length: 0.05, from: 1100, gain: 0.8, shape: 'noise' }, { at, length: 0.16, from: 105, to: 60, gain: 0.45 }]),
  // 空気の抜ける音（ブレーキ・自動扉）
  'audio/hiss': [{ length: 1.1, from: 9000, to: 5000, gain: 0.35, shape: 'noise' }]
};

// 'audio/notes:C4 E4 - G4' のように、鳴らす高さを順に書いた名前。音名と数字（A4 が440 Hz）で書き、- は1つ休む。
// 'audio/notes@0.2:G5 E5' のように、音の間隔（0.05〜2秒。既定0.45）も指定できる
const NOTES = /^audio\/notes(?:@(\d(?:\.\d+)?))?:((?:[A-G]#?[2-7]|-)(?: (?:[A-G]#?[2-7]|-)){0,31})$/;
const STEP = 0.45; // 音の間隔（秒）
const SEMITONES = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
const pitchOf = (note) => 440 * 2 ** ((SEMITONES[note[0]] + (note.includes('#') ? 1 : 0)) / 12 + Number(note.at(-1)) - 4);
function partsOf(name) {
  if (Object.hasOwn(TONES, name)) return TONES[name];
  const [, step = STEP, notes] = NOTES.exec(name) ?? [];
  if (!notes || step < 0.05 || step > 2) return undefined;
  const length = Math.min(1.1, step * 3.5); // 速い旋律で、前の音が重なりすぎないようにする
  return notes.split(' ').flatMap((note, i) => (note === '-' ? [] : [
    { at: i * step, length, from: pitchOf(note), gain: 0.3 }, { at: i * step, length: length * 0.45, from: pitchOf(note) * 2, gain: 0.08 }
  ]));
}

// 繰り返して鳴らす音（1秒か2秒で、つなぎ目がない）。loopSound と playLoop に使う
//   audio/rumble : 走る車輪・風・機械の低い響き
//   audio/motor:9: インバーター（VVVF）で回すモーター。数は1周期のパルスの数（3〜45の奇数）。rate 1 で50 Hzの電気を流したときの音
const MOTOR = /^audio\/motor:(\d{1,2})$/;
const MOTOR_HZ = 50;
function pulsesOf(name) {
  const pulses = Number(MOTOR.exec(name)?.[1]);
  return pulses >= 3 && pulses <= 45 && pulses % 2 ? pulses : null;
}
// 電圧を細かく切るため、パルスの数の倍音の両側（側帯波）が強く鳴る
function motorSamples(pulses) {
  const parts = [[1, 0.16], [2, 0.1], [6, 0.08], [pulses - 2, 0.2], [pulses + 2, 0.2], [pulses - 4, 0.06], [pulses + 4, 0.06],
    [pulses * 2 - 1, 0.13], [pulses * 2 + 1, 0.13], [pulses * 3 - 2, 0.05], [pulses * 3 + 2, 0.05]]
    .filter(([order]) => order > 0 && order * MOTOR_HZ < RATE / 2);
  // 倍音はすべて MOTOR_HZ の整数倍のため、1周期だけ計算して繰り返す（鳴り始めに描画を止めない）
  const period = Float32Array.from({ length: RATE / MOTOR_HZ }, (_, i) => 0.8 *
    parts.reduce((sum, [order, gain], k) => sum + gain * Math.sin(2 * Math.PI * (order * MOTOR_HZ * i / RATE + k * k * 0.13)), 0));
  const samples = new Float32Array(RATE);
  for (let i = 0; i < RATE; i += period.length) samples.set(period, i);
  return samples;
}
function rumbleSamples() {
  const total = RATE * 2, fade = RATE / 2, raw = new Float32Array(total + fade);
  let seed = 7, low = 0, lower = 0;
  for (let i = 0; i < raw.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    low += (seed / 2147483648 - 1 - low) * 0.06;
    lower += (low - lower) * 0.06;
    raw[i] = lower;
  }
  // 終わりの続きを始まりに重ね、つなぎ目をなくす
  const joined = raw.slice(0, total).map((value, i) => (i < fade ? value * Math.sqrt(i / fade) + raw[total + i] * Math.sqrt(1 - i / fade) : value));
  const peak = joined.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  return joined.map((value) => value * 0.7 / peak);
}

export const hasTone = (name) => name === 'audio/rumble' || pulsesOf(name) !== null || Boolean(partsOf(name)?.length);

// 名前の音のWAV（ArrayBuffer）
export function renderTone(name) {
  if (name === 'audio/rumble') return wavOf(rumbleSamples());
  if (pulsesOf(name) !== null) return wavOf(motorSamples(pulsesOf(name)));
  const parts = partsOf(name);
  const count = Math.ceil(Math.max(...parts.map(({ at = 0, length }) => at + length)) * RATE);
  const samples = new Float32Array(count);
  let seed = 1;
  for (const { at = 0, length, from, to = from, gain, shape = 'sine' } of parts) {
    const start = Math.floor(at * RATE);
    const total = Math.floor(length * RATE);
    let phase = 0;
    let smooth = 0;
    for (let i = 0; i < total; i++) {
      const progress = i / total;
      const pitch = from + (to - from) * progress;
      phase += pitch / RATE;
      let value;
      if (shape === 'noise') {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        smooth += (seed / 2147483648 - 1 - smooth) * (1 - Math.exp(-2 * Math.PI * pitch / RATE));
        value = smooth;
      } else value = shape === 'square' ? Math.sign(Math.sin(2 * Math.PI * phase)) : Math.sin(2 * Math.PI * phase);
      // 立ち上がりを短く、終わりを徐々に小さくして、つなぎ目の雑音を防ぐ
      samples[start + i] += value * gain * Math.min(1, i / 60) * (1 - progress) ** 2;
    }
  }
  return wavOf(samples);
}

function wavOf(samples) {
  const count = samples.length;
  const view = new DataView(new ArrayBuffer(44 + count * 2));
  const text = (offset, value) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, count * 2, true);
  samples.forEach((value, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, value)) * 32767, true));
  return view.buffer;
}
