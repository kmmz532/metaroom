// Default bangs, generated at runtime so the avatar files stay untouched.
// Back hair already differs per avatar; only the bangs are a choice.
// The blunt style is the hair geometry with the fringe actually cut at a
// straight line, swapped in while the style is selected.
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Node name for the cut-bangs duplicate in exports that keep both styles
// as separate meshes (VRChat). The runtime swaps geometry on 'Hair'
// instead, so hairstyleChoice() itself carries no nodes.
export const PARALLEL_HAIR_NODE = 'HairParallel';

export function hairstyleChoice() {
  return {
    id: 'hair',
    value: 'standardHair',
    options: [
      { id: 'standardHair', nodes: [] },
      { id: 'parallelHair', nodes: [] }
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
  const side = smooth(width * 0.12, width * 0.22, Math.abs(x - centre));
  return max[1] - 0.23 - 0.18 * side;
}

const isFront = (z, { min }) => z < min[2] + 0.17;

// Clip the front hair triangles at the cut line, keeping strand notches.
// attributes: { name: { array, itemSize } }; returns the same shape plus index.
// groups are ranges over the input index (the MToon outline adds a second
// full-range group for its material); they are remapped onto the output
// index, because a mesh with a material array and no groups draws nothing.
export function cutHairGeometry(positions, indices, attributes, groups = []) {
  const bounds = boundsOf(positions);
  const out = {};
  for (const [name, { array, itemSize }] of Object.entries(attributes))
    out[name] = { array: [], itemSize, Type: array.constructor }; // skinIndex の整数型を保つ
  const index = [];
  const mapping = [];
  const seen = new Map();
  const vertex = (source, target) => {
    const key = source === target ? `${source}` : `${source}:${target}:${vertex.t}`;
    if (seen.has(key)) return seen.get(key);
    mapping.push([source, target, vertex.t]);
    for (const [name, { array, itemSize }] of Object.entries(attributes)) {
      // Skinning attributes copy the nearer endpoint instead of blending.
      const t = /skin|joint|weight/i.test(name) ? (vertex.t < 0.5 ? 0 : 1) : vertex.t;
      for (let k = 0; k < itemSize; k++)
        out[name].array.push(array[source * itemSize + k] +
          (array[target * itemSize + k] - array[source * itemSize + k]) * t);
    }
    const position = out.position ?? out.POSITION;
    const id = position.array.length / 3 - 1;
    seen.set(key, id);
    return id;
  };
  // Output index offset before each input triangle, for remapping groups.
  const offsets = [];
  for (let i = 0; i + 2 < indices.length; i += 3) {
    offsets.push(index.length);
    const tri = [indices[i], indices[i + 1], indices[i + 2]];
    const centreX = tri.reduce((sum, v) => sum + positions[v * 3], 0) / 3;
    const width = bounds.max[0] - bounds.min[0];
    // 左右のもみあげは切らない（中央の前髪だけ切る）
    if (!tri.some((v) => isFront(positions[v * 3 + 2], bounds)) ||
        Math.abs(centreX - (bounds.min[0] + bounds.max[0]) / 2) > width * 0.24) {
      for (const v of tri) { vertex.t = 0; index.push(vertex(v, v)); }
      continue;
    }
    const clipped = [];
    const onCut = [];
    for (let e = 0; e < 3; e++) {
      const a = tri[e];
      const b = tri[(e + 1) % 3];
      const da = positions[a * 3 + 1] - cutLine(positions[a * 3], bounds);
      const db = positions[b * 3 + 1] - cutLine(positions[b * 3], bounds);
      if (da >= 0) {
        vertex.t = 0;
        clipped.push(vertex(a, a));
        onCut.push(false);
      }
      if ((da >= 0) !== (db >= 0)) {
        vertex.t = da / (da - db);
        clipped.push(vertex(a, b));
        onCut.push(true);
      }
    }
    for (let e = 1; e + 1 < clipped.length; e++) index.push(clipped[0], clipped[e], clipped[e + 1]);
    // Cap the cut edge: extrude boundary segments toward the head axis so
    // the hollow strand interior is not visible.
    for (let e = 0; e < clipped.length; e++) {
      const a = clipped[e];
      const b = clipped[(e + 1) % clipped.length];
      if (!onCut[e] || !onCut[(e + 1) % clipped.length] || a === b) continue;
      const cap = (id) => {
        const [source, target, t] = mapping[id];
        mapping.push([source, target, t]);
        for (const [name, { itemSize }] of Object.entries(attributes)) {
          const from = out[name].array;
          for (let k = 0; k < itemSize; k++) from.push(from[id * itemSize + k]);
        }
        const position = out.position ?? out.POSITION;
        const at = position.array.length - 3;
        position.array[at] *= 0.94;
        position.array[at + 2] = position.array[at + 2] * 0.94 + 0.005;
        const normal = out.normal ?? out.NORMAL;
        if (normal) {
          const nAt = normal.array.length - 3;
          normal.array[nAt] = 0;
          normal.array[nAt + 1] = -1;
          normal.array[nAt + 2] = 0;
        }
        return position.array.length / 3 - 1;
      };
      const aIn = cap(a);
      const bIn = cap(b);
      index.push(a, bIn, b, a, aIn, bIn);
    }
  }
  offsets.push(index.length);
  for (const attribute of Object.values(out)) {
    attribute.array = attribute.Type.from(attribute.array);
    delete attribute.Type;
  }
  const remapped = groups.flatMap(({ start, count, materialIndex }) => {
    const from = offsets[Math.floor(start / 3)] ?? index.length;
    const to = offsets[Math.ceil((start + count) / 3)] ?? index.length;
    return to > from ? [{ start: from, count: to - from, materialIndex }] : [];
  });
  return { attributes: out, index: new Uint32Array(index), mapping, groups: remapped };
}
