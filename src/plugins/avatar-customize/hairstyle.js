// Default hairstyles, generated as morphs so the avatar files stay untouched.
// Both styles share parallel straight bangs; girl is long at the back,
// boy is short at the back.
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const HAIRSTYLE_MORPHS = ['bangs_parallel', 'hair_long', 'hair_short'];

export function hairstyleChoice() {
  return {
    id: 'hair',
    value: 'standardHair',
    options: [
      { id: 'standardHair', nodes: [] },
      { id: 'girlHair', nodes: [], morphs: { bangs_parallel: 1, hair_long: 1 } },
      { id: 'boyHair', nodes: [], morphs: { bangs_parallel: 1, hair_short: 1 } }
    ]
  };
}

// positions: flat xyz array. Returns one flat delta array per morph.
export function hairstyleDeltas(positions) {
  const deltas = HAIRSTYLE_MORPHS.map(() => new Float32Array(positions.length));
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    const front = smooth(0.08, 0.2, z);
    const band = (1 - smooth(1.18, 1.28, y)) * smooth(0.92, 1.02, y);
    const center = 1 - smooth(0.14, 0.24, Math.abs(x));
    const back = 1 - smooth(-0.02, 0.1, z);
    const low = smooth(1.12, 0.98, y);
    const side = Math.max(back, smooth(0.16, 0.26, Math.abs(x))) * low;
    // Parallel straight bangs, shared by both styles.
    deltas[0][i + 1] = -0.055 * front * band * center;
    deltas[0][i + 2] = 0.012 * front * band * center;
    // Girl: back and side hair extends downward.
    deltas[1][i] = 0.01 * side * Math.sign(x);
    deltas[1][i + 1] = -0.16 * side;
    deltas[1][i + 2] = -0.02 * back * low;
    // Boy: back and side hair cropped short.
    deltas[2][i] = -0.01 * side * Math.sign(x);
    deltas[2][i + 1] = 0.14 * side;
    deltas[2][i + 2] = 0.01 * back * low;
  }
  return deltas;
}
