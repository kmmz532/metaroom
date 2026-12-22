import { cleanCustomValue, customizationPalette, recolorPixels } from './model.js';
import { compactVrm } from './vrm-compact.js';
import { applyShape } from './vrm-shape.js';
import { HAIRSTYLE_MORPHS, hairstyleChoice, hairstyleDeltas } from './hairstyle.js';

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

function useFloatUvs(model, binary, append) {
  const indices = new Set(model.meshes.flatMap(({ primitives }) => primitives.flatMap(({ attributes }) =>
    Object.entries(attributes).filter(([name]) => name.startsWith('TEXCOORD_')).map(([, index]) => index))));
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
  const sourceImage = await createImageBitmap(image, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = document.createElement('canvas');
  // Bake at the larger resolution so a small mask does not blur the texture.
  canvas.width = Math.max(maskImage.width, sourceImage.width);
  canvas.height = Math.max(maskImage.height, sourceImage.height);
  try {
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const { width, height } = canvas;
    context.imageSmoothingEnabled = false;
    context.drawImage(maskImage, 0, 0, width, height);
    const maskPixels = context.getImageData(0, 0, width, height).data;
    context.clearRect(0, 0, width, height);
    context.imageSmoothingEnabled = true;
    context.drawImage(sourceImage, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height);
    recolor(pixels.data, maskPixels);
    context.putImageData(pixels, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob(
      (png) => png ? resolve(png) : reject(new Error('Could not encode VRM texture')), 'image/png'
    ));
  } finally {
    maskImage.close();
    sourceImage.close();
  }
}

async function bakeColors(model, binary, definition, colors, append, encodeTexture) {
  const { base, target, changed } = customizationPalette(definition.zones, colors);
  const readImage = (index, type) => {
    const { byteOffset = 0, byteLength } = model.bufferViews[index];
    return new Blob([binary.subarray(byteOffset, byteOffset + byteLength)], { type });
  };
  const worn = new Set(model.nodes.flatMap(({ mesh }) =>
    model.meshes[mesh]?.primitives.map(({ material }) => material) ?? []
  ));
  for (const [index, material] of (model.materials ?? []).entries()) {
    const layer = definition.masks?.[material.name];
    if (!worn.has(index) || !layer?.zones.some((zone) => colors[zone])) continue;
    const legacy = model.extensions.VRM?.materialProperties?.[index]?.textureProperties;
    const baseColor = material.pbrMetallicRoughness?.baseColorTexture;
    const original = model.textures[legacy?._MainTex ?? baseColor?.index];
    if (!original) continue;
    const image = model.images[original.source];
    if (image.mimeType === 'image/ktx2')
      throw new Error('KTX2 textures cannot be recoloured for VRM export');
    const png = await encodeTexture(readImage(image.bufferView, image.mimeType), readImage(layer.view, 'image/png'),
      (pixels, mask) => recolorPixels(pixels, pixels.slice(), mask, base, target, changed));
    const source = model.images.length;
    model.images.push({ name: image.name, mimeType: 'image/png', bufferView: append(new Uint8Array(await png.arrayBuffer())) });
    const texture = model.textures.length;
    model.textures.push({ sampler: original.sampler, source });
    // Replace every slot that pointed at the original texture (outline,
    // matcap, rim, ...), or they keep the old colour.
    const originalIndex = legacy?._MainTex ?? baseColor?.index;
    const walk = (value) => {
      if (!value || typeof value !== 'object') return;
      if (value.index === originalIndex) value.index = texture;
      for (const child of Object.values(value)) walk(child);
    };
    walk(material);
    if (legacy) for (const key of Object.keys(legacy))
      if (legacy[key] === originalIndex) legacy[key] = texture;
  }
}

// Bake directly into the source VRM so its expressions, springs and license metadata survive.
export async function exportCustomizedVrm(bytes, value, { encodeTexture = bakePng } = {}) {
  const { model, binary } = readVrm(bytes);
  const source = model.extras?.customize;
  if (!source?.zones) throw new Error('VRM has no customization');
  const definition = { choices: [], toggles: [], ...source };
  const settings = cleanCustomValue(definition, value);
  const views = model.bufferViews.map(({ byteOffset = 0, byteLength }) => binary.subarray(byteOffset, byteOffset + byteLength));
  const chunks = [binary];
  let length = binary.byteLength;
  function append(data, target) {
    const index = model.bufferViews.length;
    model.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: data.byteLength, ...(target && { target }) });
    views.push(data);
    const pad = padding(data.byteLength);
    chunks.push(data, new Uint8Array(pad));
    length += data.byteLength + pad;
    return index;
  }
  // Generated hairstyles: add the choice and morph targets the runtime uses.
  const hairNode = model.nodes.find((node) => node.name === 'Hair' && node.mesh !== undefined);
  const isDefault = ['top', 'bottom', 'eyes'].every((id) =>
    definition.choices.some((choice) => choice.id === id));
  if (hairNode && isDefault && settings.choices.hair === 'parallelHair' &&
      !definition.choices.some((choice) => choice.id === 'hair')) {
    definition.choices = [...definition.choices, hairstyleChoice()];
    const mesh = model.meshes[hairNode.mesh];
    const primitive = mesh.primitives[0];
    const accessor = model.accessors[primitive.attributes.POSITION];
    const view = model.bufferViews[accessor.bufferView];
    const offset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const stride = view.byteStride ?? 12;
    const positions = new Float32Array(accessor.count * 3);
    const sourceView = new DataView(binary.buffer, binary.byteOffset);
    for (let i = 0; i < accessor.count; i++)
      for (let axis = 0; axis < 3; axis++)
        positions[i * 3 + axis] = sourceView.getFloat32(offset + i * stride + axis * 4, true);
    const normalAccessor = model.accessors[primitive.attributes.NORMAL];
    const normals = new Float32Array(accessor.count * 3);
    if (normalAccessor) {
      const normalView = model.bufferViews[normalAccessor.bufferView];
      const normalOffset = (normalView.byteOffset ?? 0) + (normalAccessor.byteOffset ?? 0);
      const normalStride = normalView.byteStride ?? 12;
      for (let i = 0; i < accessor.count; i++)
        for (let axis = 0; axis < 3; axis++)
          normals[i * 3 + axis] =
            sourceView.getFloat32(normalOffset + i * normalStride + axis * 4, true);
    }
    const appendAccessor = (data) => model.accessors.push({
      bufferView: append(new Uint8Array(data.buffer)),
      componentType: 5126,
      count: accessor.count,
      type: 'VEC3'
    }) - 1;
    primitive.targets = [
      ...(primitive.targets ?? []),
      ...hairstyleDeltas(positions, normals).map((delta) => ({
        POSITION: appendAccessor(delta.position),
        NORMAL: appendAccessor(delta.normal)
      }))
    ];
    mesh.extras = { ...mesh.extras, targetNames: [...(mesh.extras?.targetNames ?? []), ...HAIRSTYLE_MORPHS] };
    mesh.weights = [...(mesh.weights ?? []), ...HAIRSTYLE_MORPHS.map(() => 0)];
    hairNode.weights = [...(hairNode.weights ?? []), ...HAIRSTYLE_MORPHS.map(() => 0)];
  }
  const hidden = applyShape(model, definition, settings, (index) => views[index], append);
  useFloatUvs(model, binary, append);
  await bakeColors(model, binary, definition, settings.colors, append, encodeTexture);
  delete model.extras.customize;
  // The thumbnail shows the original outfit; drop it when anything changed.
  if (Object.keys(settings.colors).length || Object.keys(settings.choices).length || settings.hidden.length) {
    if (model.extensions.VRM?.meta) delete model.extensions.VRM.meta.texture;
    if (model.extensions.VRMC_vrm?.meta) delete model.extensions.VRMC_vrm.meta.thumbnailImage;
  }
  const compact = compactVrm(model, (index) => views[index], hidden);
  return packVrm(model, compact?.chunks ?? chunks, compact?.length ?? length);
}
