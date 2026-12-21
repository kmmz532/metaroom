import { cleanCustomValue, customizationMorphs, customizationPalette, recolorPixels, visibleNodes } from './avatar-customize.js';

const GLB = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const padding = (length) => (4 - (length % 4)) % 4;

function readVrm(bytes) {
  const view = new DataView(bytes);
  if (view.byteLength < 28 || view.getUint32(0, true) !== GLB || view.getUint32(4, true) !== 2 ||
      view.getUint32(8, true) !== view.byteLength || view.getUint32(16, true) !== JSON_CHUNK)
    throw new Error('Invalid VRM container');
  const jsonEnd = 20 + view.getUint32(12, true);
  if (jsonEnd + 8 > view.byteLength || view.getUint32(jsonEnd + 4, true) !== BIN_CHUNK ||
      jsonEnd + 8 + view.getUint32(jsonEnd, true) !== view.byteLength)
    throw new Error('Invalid VRM buffer');
  const model = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonEnd - 20)));
  if ((!model.extensions?.VRM && !model.extensions?.VRMC_vrm) || model.buffers?.length !== 1 ||
      model.buffers[0].uri !== undefined || model.images?.some((image) => image.uri !== undefined))
    throw new Error('Expected a self-contained VRM');
  return { model, binary: new Uint8Array(bytes, jsonEnd + 8) };
}

function chunkHeader(length, type) {
  const header = new DataView(new ArrayBuffer(8));
  header.setUint32(0, length, true);
  header.setUint32(4, type, true);
  return header.buffer;
}

function packVrm(model, chunks, length) {
  model.buffers[0].byteLength = length;
  const json = new TextEncoder().encode(JSON.stringify(model));
  const spaces = new Uint8Array(padding(json.byteLength)).fill(0x20);
  const jsonLength = json.byteLength + spaces.byteLength;
  const header = new DataView(new ArrayBuffer(12));
  header.setUint32(0, GLB, true);
  header.setUint32(4, 2, true);
  header.setUint32(8, 28 + jsonLength + length, true);
  return new Blob([
    header.buffer, chunkHeader(jsonLength, JSON_CHUNK), json, spaces, chunkHeader(length, BIN_CHUNK), ...chunks
  ], { type: 'model/gltf-binary' });
}

function applyShape(model, definition, value) {
  const visible = visibleNodes(definition, value);
  const morphs = customizationMorphs(definition, value.choices);
  const changeWeights = (names, weights) => names.map((name, i) => morphs[name] ?? weights?.[i] ?? 0);
  for (const mesh of model.meshes) {
    const names = mesh.extras?.targetNames;
    if (names?.some((name) => Object.hasOwn(morphs, name))) mesh.weights = changeWeights(names, mesh.weights);
  }
  // Leave node and mesh indices intact for the humanoid, spring bones and expression references.
  for (const node of model.nodes) {
    if (visible.get(node.name) === false && node.mesh !== undefined) {
      delete node.mesh;
      delete node.skin;
      delete node.weights;
    } else if (node.mesh !== undefined) {
      const mesh = model.meshes[node.mesh];
      const names = mesh.extras?.targetNames;
      if (names?.some((name) => Object.hasOwn(morphs, name)))
        node.weights = changeWeights(names, node.weights ?? mesh.weights);
    }
  }
}

function useFloatUvs(model, binary, append) {
  const indices = new Set(model.meshes.flatMap(({ primitives }) => primitives.map(({ attributes }) => attributes.TEXCOORD_0)));
  for (const index of indices) {
    const accessor = model.accessors[index];
    if (!accessor?.normalized || ![5121, 5123].includes(accessor.componentType)) continue;
    if (accessor.sparse) throw new Error('Unsupported sparse integer VRM UVs');
    const view = model.bufferViews[accessor.bufferView];
    const input = new DataView(binary.buffer, binary.byteOffset + (view.byteOffset ?? 0), view.byteLength);
    const output = new Float32Array(accessor.count * 2);
    const short = accessor.componentType === 5123;
    const size = short ? 2 : 1;
    const max = short ? 65535 : 255;
    for (let vertex = 0; vertex < accessor.count; vertex++) {
      const offset = (accessor.byteOffset ?? 0) + vertex * (view.byteStride || 2 * size);
      for (let axis = 0; axis < 2; axis++) {
        const i = offset + axis * size;
        output[vertex * 2 + axis] = (short ? input.getUint16(i, true) : input.getUint8(i)) / max;
      }
    }
    accessor.bufferView = append(new Uint8Array(output.buffer), 34962);
    accessor.componentType = 5126;
    delete accessor.normalized;
    delete accessor.byteOffset;
    for (const key of ['min', 'max']) if (accessor[key]) accessor[key] = accessor[key].map((v) => v / max);
  }
}

async function bakePng(image, mask, recolor) {
  const maskImage = await createImageBitmap(mask, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = maskImage.width;
  canvas.height = maskImage.height;
  try {
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const { width, height } = canvas;
    context.drawImage(maskImage, 0, 0);
    const maskPixels = context.getImageData(0, 0, width, height).data;
    context.clearRect(0, 0, width, height);
    const source = await createImageBitmap(image);
    try {
      context.drawImage(source, 0, 0, width, height);
    } finally {
      source.close();
    }
    const pixels = context.getImageData(0, 0, width, height);
    recolor(pixels.data, maskPixels);
    context.putImageData(pixels, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob(
      (png) => png ? resolve(png) : reject(new Error('Could not encode VRM texture')), 'image/png'
    ));
  } finally {
    maskImage.close();
  }
}

async function bakeColors(model, binary, definition, colors, append, encodeTexture) {
  const { base, target, changed } = customizationPalette(definition.zones, colors);
  const readImage = (index, type) => {
    const { byteOffset = 0, byteLength } = model.bufferViews[index];
    return new Blob([binary.subarray(byteOffset, byteOffset + byteLength)], { type });
  };
  for (const [index, material] of (model.materials ?? []).entries()) {
    const layer = definition.masks?.[material.name];
    if (!layer?.zones.some((zone) => colors[zone])) continue;
    const legacy = model.extensions.VRM?.materialProperties?.[index]?.textureProperties;
    const baseColor = material.pbrMetallicRoughness?.baseColorTexture;
    const shade = material.extensions?.VRMC_materials_mtoon?.shadeMultiplyTexture;
    const original = model.textures[legacy?._MainTex ?? baseColor?.index];
    if (!original) continue;
    const image = model.images[original.source];
    const png = await encodeTexture(readImage(image.bufferView, image.mimeType), readImage(layer.view, 'image/png'),
      (pixels, mask) => recolorPixels(pixels, pixels.slice(), mask, base, target, changed));
    const source = model.images.length;
    model.images.push({ name: image.name, mimeType: 'image/png', bufferView: append(new Uint8Array(await png.arrayBuffer())) });
    const texture = model.textures.length;
    model.textures.push({ ...original, source });
    if (baseColor) baseColor.index = texture;
    if (shade) shade.index = texture;
    if (legacy) {
      legacy._MainTex = texture;
      if (legacy._ShadeTexture !== undefined) legacy._ShadeTexture = texture;
    }
  }
}

// Bake directly into the source VRM so its expressions, springs and license metadata survive.
export async function exportCustomizedVrm(bytes, value, { encodeTexture = bakePng } = {}) {
  const { model, binary } = readVrm(bytes);
  const source = model.extras?.customize;
  if (!source?.zones) throw new Error('VRM has no customization');
  const definition = { choices: [], toggles: [], ...source };
  const settings = cleanCustomValue(definition, value);
  const chunks = [binary];
  let length = binary.byteLength;
  function append(data, target) {
    const index = model.bufferViews.length;
    model.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: data.byteLength, ...(target && { target }) });
    const pad = padding(data.byteLength);
    chunks.push(data, new Uint8Array(pad));
    length += data.byteLength + pad;
    return index;
  }
  applyShape(model, definition, settings);
  useFloatUvs(model, binary, append);
  await bakeColors(model, binary, definition, settings.colors, append, encodeTexture);
  delete model.extras.customize;
  return packVrm(model, chunks, length);
}
