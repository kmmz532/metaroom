// 驚き・恐怖の口。丸く開く形（mouthO）とへの字（mouthFrown）を混ぜ、割合を細かく変えて震わせる。
// 付属のアバターは素の顔が少し微笑んでいて、口の重みの合計が1のときだけ笑みが消える。そのため、合計を常に1にする
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// open: 口の開き（0〜1）/ time: 秒 / tremble: 呼吸と震えの強さ（0〜1）/ has(id): アバターがその部品を持つか
export function scaredMouth({ open, time = 0, tremble = 1, has = () => true }) {
  const breathing = Math.sin(time * Math.PI * 2 / 1.25) * 0.16 * tremble;
  const wobble = (Math.sin(time * 19) * 0.6 + Math.sin(time * 31 + 1) * 0.4) * 0.12 * tremble;
  const weight = clamp(open + breathing + wobble, 0.1, 1);
  if (has('mouthO')) return has('mouthFrown') ? { mouthO: weight, mouthFrown: 1 - weight } : { mouthO: weight };
  return has('mouthOpen') ? { mouthOpen: weight } : {};
}
