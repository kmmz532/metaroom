// VRM の頂点の値の端数を丸め、gzip・brotli で配信するときの転送量を減らす。形式・大きさ・頂点の数は変わらない。
// 誤差は、位置が 8 µm、法線が 0.001、UV が 1/65536、表情の移動量が 2 µm 以下で、表示では見分けられない
const FLOAT = 5126;
const SIZE = { VEC2: 2, VEC3: 3 };
const STEPS = { POSITION: 2 ** 16, NORMAL: 2 ** 9, TEXCOORD_0: 2 ** 15 };
const MORPH_STEPS = { POSITION: 2 ** 18 };

// bytes: VRM（GLB）の Buffer。丸めた写しを返す。GLB として読めないものは、そのまま返す
export function compactVrm(bytes) {
  if (bytes.length < 28 || bytes.toString('latin1', 0, 4) !== 'glTF') return bytes;
  const jsonLength = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength));
  const start = 28 + jsonLength; // GLB の見出し 12 + JSON の見出し 8 + BIN の見出し 8
  const out = Buffer.from(bytes);
  const done = new Set();
  const round = (view, offset, count, size, step) => {
    const { byteOffset = 0, byteStride = size * 4, buffer = 0 } = json.bufferViews[view];
    if (buffer !== 0) return;
    for (let i = 0; i < count; i++)
      for (let k = 0; k < size; k++) {
        const at = start + byteOffset + offset + i * byteStride + k * 4;
        // + 0 は、-0 を 0 にそろえる
        out.writeFloatLE(Math.round(bytes.readFloatLE(at) * step) / step + 0, at);
      }
  };
  const roundAccessor = (index, step) => {
    const accessor = json.accessors[index];
    const size = SIZE[accessor.type];
    if (!step || !size || accessor.componentType !== FLOAT || done.has(index)) return;
    done.add(index);
    if (accessor.bufferView !== undefined)
      round(accessor.bufferView, accessor.byteOffset ?? 0, accessor.count, size, step);
    if (accessor.sparse) {
      const { count, values } = accessor.sparse;
      round(values.bufferView, values.byteOffset ?? 0, count, size, step);
    }
  };
  for (const { primitives } of json.meshes ?? [])
    for (const { attributes, targets = [] } of primitives) {
      for (const [name, index] of Object.entries(attributes)) roundAccessor(index, STEPS[name]);
      for (const target of targets)
        for (const [name, index] of Object.entries(target)) roundAccessor(index, MORPH_STEPS[name]);
    }
  return out;
}
