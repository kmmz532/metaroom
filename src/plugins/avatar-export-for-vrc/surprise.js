// MetaRoom の「驚き」（目を見開き、口を震わせ、視線を泳がせる）を、繰り返し再生する表情として書き出す
import { anxiousGaze } from '../../avatar/anxious-eyes.js';
import { scaredBrows } from '../../avatar/scared-brows.js';
import { scaredMouth } from '../../avatar/scared-mouth.js';

export const SURPRISED = 'metaroom:surprised';
const RATE = 30;
const FRAMES = 246; // 8.2秒。視線の動き（2.05秒）の4周期
const FADE = 15; // 口の震えの終わりを、始まりへつなぐ長さ
const GAZE = 0.8;
const EXPRESSIONS = { eyeWide: 'custom:eyeWide', browSad: 'custom:browSad', browUp: 'custom:browUp', mouthO: 'o', mouthOpen: 'a', mouthFrown: 'custom:mouthFrown' };
// 視線を動かすモーフ。FX レイヤーは目の骨を動かせないため、瞳の頂点を動かす
const GAZE_SHAPES = { gazeLeft: { axis: 1, side: 1 }, gazeRight: { axis: 1, side: -1 }, gazeDown: { axis: 0, side: 1 }, gazeUp: { axis: 0, side: -1 } };

const eyesOf = (model) => new Set((model.extensions?.VRM?.humanoid?.humanBones ?? [])
  .filter(({ bone }) => bone === 'leftEye' || bone === 'rightEye').map(({ node }) => node));

// VRM の視線の設定に従い、目の骨を回す角度（ラジアン）
function gazeAngle(model, axis, angle) {
  const { lookAtHorizontalInner, lookAtVerticalDown } = model.extensions.VRM.firstPerson ?? {};
  const { xRange = 90, yRange = 10 } = (axis ? lookAtHorizontalInner : lookAtVerticalDown) ?? {};
  return Math.min(1, Math.abs(angle) * 180 / Math.PI / (xRange || 90)) * yRange * Math.PI / 180;
}

const gazeAt = (frame) => {
  const { yaw, pitch } = anxiousGaze(frame / RATE, GAZE);
  return [pitch, yaw];
};
const frames = Array.from({ length: FRAMES + 1 }, (_, frame) => frame);
const largest = (axis) => Math.max(...frames.map((frame) => Math.abs(gazeAt(frame)[axis])));

// 標準アバターのように、口を丸く開ける形を持つモデルだけが対象
export function surprisedExpression(model, expressions) {
  const available = new Set(expressions.filter(({ bindCount }) => bindCount > 0).map(({ id }) => id));
  const has = (id) => available.has(EXPRESSIONS[id]);
  if (!has('eyeWide') || !has('mouthO')) return null;
  const mouthAt = (frame) => scaredMouth({ open: 0.72, time: frame / RATE, has });
  const curves = [
    ...['eyeWide', ...Object.keys(scaredBrows({ has }))].map((id) => ({ expression: EXPRESSIONS[id], values: [1] })),
    ...Object.keys(mouthAt(0)).map((id) => ({ expression: EXPRESSIONS[id], values: frames.map((frame) => {
      const back = Math.max(0, (frame - (FRAMES - FADE)) / FADE);
      return mouthAt(frame)[id] * (1 - back) + mouthAt(frame - FRAMES)[id] * back;
    }) }))
  ];
  if (eyesOf(model).size === 2)
    for (const [shape, { axis, side }] of Object.entries(GAZE_SHAPES))
      curves.push({ shape, values: frames.map((frame) => Math.max(0, gazeAt(frame)[axis] * side) / largest(axis)) });
  return { id: SURPRISED, name: 'Surprised', preset: 'unknown', custom: true, bindCount: curves.length, materialValueCount: 0,
    duration: FRAMES / RATE, curves: curves.map((curve) => ({ ...curve, values: curve.values.map((value) => Math.round(value * 1e4) / 1e4) })) };
}

// 瞳の頂点を持つ部品に、視線を動かすモーフを加える
export function addGazeShapes(model, part, anchors) {
  const eyes = eyesOf(model);
  if (eyes.size !== 2) return;
  const count = part.position.length / 3;
  const weights = Array.from({ length: count }, (_, i) => [0, 1, 2, 3].map((j) => {
    const bone = part.joints[i * 4 + j];
    return eyes.has(bone) ? { pivot: anchors.get(bone), weight: part.weights[i * 4 + j] } : null;
  }).filter((entry) => entry?.weight > 0));
  if (!weights.some((entries) => entries.length)) return;
  for (const [name, { axis, side }] of Object.entries(GAZE_SHAPES)) {
    const angle = gazeAngle(model, axis, largest(axis)) * side;
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    const [a, b] = axis ? [2, 0] : [1, 2]; // 回転する面
    const delta = new Float32Array(part.position.length);
    weights.forEach((entries, i) => {
      for (const { pivot, weight } of entries) {
        const u = part.position[i * 3 + a] - pivot[a];
        const v = part.position[i * 3 + b] - pivot[b];
        delta[i * 3 + a] += (u * cos - v * sin - u) * weight;
        delta[i * 3 + b] += (u * sin + v * cos - v) * weight;
      }
    });
    part.targets.set(name, delta);
  }
}
