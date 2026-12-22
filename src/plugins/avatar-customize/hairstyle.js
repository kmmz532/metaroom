// Default bangs, generated at runtime so the avatar files stay untouched.
// Back hair already differs per avatar; only the bangs are a choice.
// The blunt style is the original fringe cut at a straight line: a separate
// mesh clipped from the hair triangles, while a morph tucks the original
// fringe below the line into the head.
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

function boundsOf(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3)
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], positions[i + axis]);
      max[axis] = Math.max(max[axis], positions[i + axis]);
    }
  return { min, max };
}

// Cut line: straight across the centre, dropping at the sides so the
// side locks remain.
function cutLine(x, { min, max }) {
  const width = max[0] - min[0];
  const centre = (min[0] + max[0]) / 2;
  const side = smooth(width * 0.19, width * 0.31, Math.abs(x - centre));
  return max[1] - 0.23 - 0.07 * side;
}

const isFront = (z, { min }) => z < min[2] + 0.17;

// Morph delta tucking the original fringe below the cut line into the head.
export function hairstyleDeltas(positions) {
  const bounds = boundsOf(positions);
  const position = new Float32Array(positions.length);
  const normal = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (!isFront(z, bounds)) continue;
    const below = smooth(cutLine(x, bounds) + 0.02, cutLine(x, bounds) - 0.04, y);
    position[i + 2] = 0.08 * below;
  }
  return [{ position, normal }];
}

// Clip the front hair triangles at the cut line, keeping strand notches.
// attributes: { name: { array, itemSize } }; returns the same shape plus index.
export function cutBangsGeometry(positions, indices, attributes) {
  const bounds = boundsOf(positions);
  const out = {};
  for (const [name, { itemSize }] of Object.entries(attributes)) out[name] = { array: [], itemSize };
  const index = [];
  const vertex = (source, target) => {
    for (const [name, { array, itemSize }] of Object.entries(attributes)) {
      // Skinning attributes copy the nearer endpoint instead of blending.
      const t = /skin|joint|weight/i.test(name) ? (vertex.t < 0.5 ? 0 : 1) : vertex.t;
      for (let k = 0; k < itemSize; k++)
        out[name].array.push(array[source * itemSize + k] +
          (array[target * itemSize + k] - array[source * itemSize + k]) * t);
    }
    // Sit just in front of the original fringe to avoid z-fighting.
    const position = out.position ?? out.POSITION;
    position.array[position.array.length - 1] -= 0.002;
    return position.array.length / 3 - 1;
  };
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const tri = [indices[i], indices[i + 1], indices[i + 2]];
    if (!tri.some((v) => isFront(positions[v * 3 + 2], bounds))) continue;
    const clipped = [];
    for (let e = 0; e < 3; e++) {
      const a = tri[e];
      const b = tri[(e + 1) % 3];
      const da = positions[a * 3 + 1] - cutLine(positions[a * 3], bounds);
      const db = positions[b * 3 + 1] - cutLine(positions[b * 3], bounds);
      if (da >= 0) {
        vertex.t = 0;
        clipped.push(vertex(a, a));
      }
      if ((da >= 0) !== (db >= 0)) {
        vertex.t = da / (da - db);
        clipped.push(vertex(a, b));
      }
    }
    for (let e = 1; e + 1 < clipped.length; e++) index.push(clipped[0], clipped[e], clipped[e + 1]);
  }
  for (const attribute of Object.values(out)) attribute.array = new Float32Array(attribute.array);
  return { attributes: out, index: new Uint32Array(index) };
}
