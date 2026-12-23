import { cleanCustomValue, createUvIslandMask, customizationPalette, recolorPixels, stampStroke } from '../../avatar/appearance-model.js';
import { compactVrm } from './vrm-compact.js';
import { applyShape } from './vrm-shape.js';
import { cutHairGeometry, hairstyleChoice, PARALLEL_HAIR_NODE } from '../../avatar/hairstyle.js';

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
    recolor(pixels.data, maskPixels, width, height);
    context.putImageData(pixels, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob(
      (png) => png ? resolve(png) : reject(new Error('Could not encode VRM texture')), 'image/png'
    ));
  } finally {
    maskImage.close();
    sourceImage.close();
  }
}

// Neutral shade for VRChat zone colours: grey by the original luminance
// relative to the zone's base colour, so multiplying by the zone colour in
// Unity restores the initial appearance without double tinting pale zones.
function recolorNeutral(pixels, mask, base) {
  const luminance = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
  for (let i = 0; i < pixels.length; i += 4) {
    const zone = mask[i];
    if (!zone) continue;
    const mixed = mask[i + 1];
    const ratio = mixed ? mask[i + 2] / 255 : 0;
    const a = base[zone].map((channel, c) => channel + ((base[mixed]?.[c] ?? channel) - channel) * ratio);
    const shade = luminance(pixels[i], pixels[i + 1], pixels[i + 2]) / Math.max(1, luminance(a[0], a[1], a[2]));
    const grey = shade <= 1 ? 255 * shade : 255;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = grey;
  }
}

// 材質を使うプリミティブの UV 三角形（ペイントを同じ島に閉じ込めるため）
function uvTriangles(model, views, materialIndex) {
  const read = (accessorIndex) => {
    const accessor = model.accessors[accessorIndex];
    const view = views[accessor.bufferView];
    const itemSize = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type];
    const componentSize = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[accessor.componentType];
    const stride = model.bufferViews[accessor.bufferView].byteStride ?? itemSize * componentSize;
    const data = new DataView(view.buffer, view.byteOffset, view.byteLength);
    const values = new Float64Array(accessor.count * itemSize);
    for (let i = 0; i < accessor.count; i++)
      for (let k = 0; k < itemSize; k++) {
        const at = (accessor.byteOffset ?? 0) + i * stride + k * componentSize;
        values[i * itemSize + k] = accessor.componentType === 5126 ? data.getFloat32(at, true)
          : accessor.componentType === 5125 ? data.getUint32(at, true)
          : accessor.componentType === 5123
            ? data.getUint16(at, true) / (accessor.normalized ? 65535 : 1)
            : data.getUint8(at) / (accessor.normalized ? 255 : 1);
      }
    return values;
  };
  const triangles = [];
  for (const mesh of model.meshes ?? [])
    for (const primitive of mesh.primitives ?? []) {
      if (primitive.material !== materialIndex || primitive.attributes?.TEXCOORD_0 === undefined) continue;
      const uv = read(primitive.attributes.TEXCOORD_0);
      const index = primitive.indices !== undefined ? read(primitive.indices) : null;
      const total = index ? index.length : uv.length / 2;
      for (let i = 0; i + 2 < total; i += 3)
        for (let k = 0; k < 3; k++) {
          const vertex = index ? index[i + k] : i + k;
          triangles.push(uv[vertex * 2], uv[vertex * 2 + 1]);
        }
    }
  return triangles;
}

async function bakeColors(model, binary, views, definition, colors, paint, append, encodeTexture, neutral = false) {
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
    const strokes = (paint ?? []).filter((stroke) => stroke.material === material.name);
    if (!worn.has(index) || !layer ||
        (!neutral && !layer.zones.some((zone) => colors[zone]) && !strokes.length)) continue;
    const legacy = model.extensions.VRM?.materialProperties?.[index]?.textureProperties;
    const baseColor = material.pbrMetallicRoughness?.baseColorTexture;
    const original = model.textures[legacy?._MainTex ?? baseColor?.index];
    if (!original) continue;
    const image = model.images[original.source];
    if (image.mimeType === 'image/ktx2')
      throw new Error('KTX2 textures cannot be recoloured for VRM export');
    const png = await encodeTexture(readImage(image.bufferView, image.mimeType), readImage(layer.view, 'image/png'),
      (pixels, mask, width, height) => {
        if (neutral) recolorNeutral(pixels, mask, base);
        else recolorPixels(pixels, pixels.slice(), mask, base, target, changed);
        const basePixels = pixels.slice();
        const triangles = strokes.length ? uvTriangles(model, views, index) : [];
        const uvMask = triangles.length ? createUvIslandMask(triangles, width, height) : null;
        for (const stroke of strokes) stampStroke(pixels, width, height, stroke, basePixels, uvMask);
      });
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

// VRM 0.x stores the authoritative material name in the VRM extension.
// Some source files omit glTF material.name, causing Unity/UniVRM to import
// those slots as generic "Model N" materials. Restore the names before packing
// the customized VRM so Unity's imported material names still match the
// customization masks and colour plan.
function restoreVrmMaterialNames(model) {
  const legacyMaterials = model.extensions?.VRM?.materialProperties ?? [];
  for (const [index, material] of (model.materials ?? []).entries()) {
    const legacyName = legacyMaterials[index]?.name;
    if (typeof legacyName === 'string' && legacyName.trim())
      material.name = legacyName.trim();
  }
}

// Bake directly into the source VRM so its expressions, springs and license metadata survive.
export async function exportCustomizedVrm(bytes, value, { encodeTexture = bakePng, preserveChoices = false, neutralColors = false } = {}) {
  const { model, binary } = readVrm(bytes);
  restoreVrmMaterialNames(model);
  const source = model.extras?.customize;
  if (!source?.zones) throw new Error('VRM has no customization');
  const definition = { choices: [], toggles: [], ...source };
  const isDefault = ['top', 'bottom', 'eyes'].every((id) =>
    definition.choices.some((choice) => choice.id === id));
  if (isDefault && !definition.choices.some((choice) => choice.id === 'hair'))
    definition.choices = [...definition.choices, hairstyleChoice()];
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
  // Generated hairstyles: the blunt style is the hair geometry with the
  // fringe actually cut. A plain export swaps it in; an export that keeps
  // choices (VRChat) adds it as a second mesh/node so the menu can toggle
  // between the two styles. Both share the skin, so spring bones sway the
  // same way.
  const hairNode = model.nodes.find((node) => node.name === 'Hair' && node.mesh !== undefined);
  const cutPrimitive = (primitive) => {
    const sourceView = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
    const readAccessor = (accessor, { floatOnly = false } = {}) => {
      const itemSize = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type];
      const componentSize = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[accessor.componentType];
      if (!itemSize || !componentSize || accessor.sparse)
        throw new Error('Unsupported sparse or invalid hair vertex accessor');
      if (floatOnly && accessor.componentType !== 5126)
        throw new Error('Hair morph target accessors must use Float32');
      const view = model.bufferViews[accessor.bufferView];
      const stride = view.byteStride ?? itemSize * componentSize;
      if (stride < itemSize * componentSize)
        throw new Error('Invalid hair vertex attribute byteStride');
      const offset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      const array = new Float32Array(accessor.count * itemSize);
      const read = {
        5120: (at) => sourceView.getInt8(at),
        5121: (at) => sourceView.getUint8(at),
        5122: (at) => sourceView.getInt16(at, true),
        5123: (at) => sourceView.getUint16(at, true),
        5125: (at) => sourceView.getUint32(at, true),
        5126: (at) => sourceView.getFloat32(at, true)
      }[accessor.componentType];
      const max = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535, 5125: 4294967295 }[accessor.componentType];
      for (let i = 0; i < accessor.count; i++)
        for (let k = 0; k < itemSize; k++) {
          const at = offset + i * stride + k * componentSize;
          let value = read(at);
          if (accessor.normalized && accessor.componentType !== 5126)
            value = accessor.componentType === 5120 || accessor.componentType === 5122
              ? Math.max(value / max, -1)
              : value / max;
          array[i * itemSize + k] = value;
        }
      return { array, itemSize, count: accessor.count };
    };
    const readAttribute = (name) => {
      const accessor = model.accessors[primitive.attributes[name]];
      if (name.startsWith('JOINTS_') &&
          (![5121, 5123].includes(accessor.componentType) || accessor.normalized))
        throw new Error('Hair joint indices must use non-normalized Uint8 or Uint16');
      return readAccessor(accessor);
    };
    const attributes = {};
    for (const name of Object.keys(primitive.attributes)) attributes[name] = readAttribute(name);
    const positions = attributes.POSITION.array;
    const indexAccessor = model.accessors[primitive.indices];
    const indexView = model.bufferViews[indexAccessor.bufferView];
    const indexOffset = (indexView.byteOffset ?? 0) + (indexAccessor.byteOffset ?? 0);
    const indexReaders = {
      5121: (at) => sourceView.getUint8(at),
      5123: (at) => sourceView.getUint16(at, true),
      5125: (at) => sourceView.getUint32(at, true)
    };
    const readIndex = indexReaders[indexAccessor.componentType];
    if (!readIndex || indexAccessor.sparse)
      throw new Error('Unsupported hair index accessor');
    const indexSize = { 5121: 1, 5123: 2, 5125: 4 }[indexAccessor.componentType];
    const indices = new Uint32Array(indexAccessor.count);
    for (let i = 0; i < indexAccessor.count; i++)
      indices[i] = readIndex(indexOffset + i * indexSize);
    const appendAccessor = (data, type = 'VEC3', componentType = 5126, bounds = false) => {
      const accessor = {
        bufferView: append(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)),
        componentType,
        count: data.length / ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type]),
        type
      };
      if (bounds) {
        // glTF requires min/max on POSITION accessors.
        accessor.min = [Infinity, Infinity, Infinity];
        accessor.max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < data.length; i += 3)
          for (let axis = 0; axis < 3; axis++) {
            accessor.min[axis] = Math.min(accessor.min[axis], data[i + axis]);
            accessor.max[axis] = Math.max(accessor.max[axis], data[i + axis]);
          }
      }
      return model.accessors.push(accessor) - 1;
    };
    // The hair geometry with the fringe actually cut.
    const cut = cutHairGeometry(positions, indices, attributes);
    const result = { ...primitive, attributes: {}, indices: appendAccessor(cut.index, 'SCALAR', 5125) };
    for (const [name, { array, itemSize }] of Object.entries(cut.attributes)) {
      // JOINTS must stay an integer accessor in glTF.
      const data = name.startsWith('JOINTS') ? new Uint16Array(array) : array;
      result.attributes[name] = appendAccessor(
        data, ['SCALAR', 'VEC2', 'VEC3', 'VEC4'][itemSize - 1],
        name.startsWith('JOINTS') ? 5123 : 5126, name === 'POSITION');
    }
    if (primitive.targets) {
      result.targets = primitive.targets.map((target) => {
        const remapped = {};
        for (const [name, accessorIndex] of Object.entries(target)) {
          const accessor = model.accessors[accessorIndex];
          const { array: sourceValues, itemSize } = readAccessor(accessor, { floatOnly: true });
          const array = new Float32Array(cut.mapping.length * itemSize);
          cut.mapping.forEach(([source, end, t], i) => {
            for (let k = 0; k < itemSize; k++) {
              const from = sourceValues[source * itemSize + k];
              const to = sourceValues[end * itemSize + k];
              array[i * itemSize + k] = from + (to - from) * t;
            }
          });
          remapped[name] = appendAccessor(array, accessor.type);
        }
        return remapped;
      });
    }
    return result;
  };
  if (hairNode && isDefault && !preserveChoices && settings.choices.hair === 'parallelHair') {
    const mesh = model.meshes[hairNode.mesh];
    mesh.primitives = mesh.primitives.map(cutPrimitive);
  } else if (hairNode && isDefault && preserveChoices &&
      !model.nodes.some((node) => node.name === PARALLEL_HAIR_NODE)) {
    if (hairNode.children?.length)
      throw new Error('Hair node has children; cannot duplicate it for hairstyle switching');
    const mesh = model.meshes[hairNode.mesh];
    const duplicate = model.meshes.push({
      ...mesh, name: PARALLEL_HAIR_NODE, primitives: mesh.primitives.map(cutPrimitive)
    }) - 1;
    const nodeIndex = model.nodes.push({ ...hairNode, name: PARALLEL_HAIR_NODE, mesh: duplicate }) - 1;
    const hairIndex = model.nodes.indexOf(hairNode);
    const parent = model.nodes.find((node) => node.children?.includes(hairIndex));
    if (parent) parent.children.push(nodeIndex);
    else (model.scenes[model.scene ?? 0].nodes ??= []).push(nodeIndex);
  }
  const hidden = preserveChoices ? null : applyShape(model, definition, settings, (index) => views[index], append);
  useFloatUvs(model, binary, append);
  await bakeColors(model, binary, views, definition, settings.colors, settings.paint, append, encodeTexture, neutralColors);
  if (preserveChoices) return packVrm(model, chunks, length);
  delete model.extras.customize;
  // The thumbnail shows the original outfit; drop it when anything changed.
  if (Object.keys(settings.colors).length || Object.keys(settings.choices).length || settings.hidden.length) {
    if (model.extensions.VRM?.meta) delete model.extensions.VRM.meta.texture;
    if (model.extensions.VRMC_vrm?.meta) delete model.extensions.VRMC_vrm.meta.thumbnailImage;
  }
  const compact = compactVrm(model, (index) => views[index], hidden);
  return packVrm(model, compact?.chunks ?? chunks, compact?.length ?? length);
}
