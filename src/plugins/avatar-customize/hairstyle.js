// Default hairstyles, generated as morphs so the avatar files stay untouched.
// Back hair already differs per avatar; only the bangs are a choice.
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const HAIRSTYLE_MORPHS = ['bangs_parallel'];

export function hairstyleChoice() {
  return {
    id: 'hair',
    value: 'standardHair',
    options: [
      { id: 'standardHair', nodes: [] },
      { id: 'parallelHair', nodes: [], morphs: { bangs_parallel: 1 } }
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
    const front = 1 - smooth(-0.14, -0.02, z); // face side is -Z in these models
    const band = (1 - smooth(1.18, 1.28, y)) * smooth(0.92, 1.02, y);
    const center = 1 - smooth(0.14, 0.24, Math.abs(x));
    // Blunt bangs: pull the fringe edge to one straight line, replacing
    // the standard fringe shape instead of adding below it.
    deltas[0][i + 1] = (1.1 - y) * front * band * center;
    deltas[0][i + 2] = -0.012 * front * band * center;
  }
  return deltas;
}
