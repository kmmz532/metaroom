// Default bangs, generated as a morph so the avatar files stay untouched.
// Back hair already differs per avatar; only the bangs are a choice.
// Coordinates are relative to the hair bounds, anchored at the top of the
// head, so models of a different size still get the fringe in place.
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

// positions/normals: flat xyz arrays. Returns [{ position, normal }] deltas.
export function hairstyleDeltas(positions, normals) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3)
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], positions[i + axis]);
      max[axis] = Math.max(max[axis], positions[i + axis]);
    }
  const width = max[0] - min[0];
  const line = max[1] - 0.22; // fringe edge, below the top of the head
  const position = new Float32Array(positions.length);
  const normal = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    const front = 1 - smooth(min[2] + 0.05, min[2] + 0.17, z); // face side is -Z
    const band = (1 - smooth(line + 0.08, line + 0.18, y)) * smooth(line - 0.18, line - 0.08, y);
    const center = 1 - smooth(width * 0.24, width * 0.41, Math.abs(x - (min[0] + max[0]) / 2));
    const weight = front * band * center;
    // Blunt bangs: pull the fringe edge to one straight line, replacing
    // the standard fringe shape instead of adding below it.
    position[i + 1] = (line - y) * weight;
    position[i + 2] = -0.012 * weight;
    if (normals) {
      // Shade the flattened fringe as facing forward and slightly down.
      const target = [0, -0.29, -0.96];
      for (let axis = 0; axis < 3; axis++)
        normal[i + axis] = (target[axis] - normals[i + axis]) * weight;
    }
  }
  return [{ position, normal }];
}
