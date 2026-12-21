const supportedExtensions = new Set([
  'VRM', 'VRMC_vrm', 'VRMC_materials_mtoon', 'VRMC_springBone', 'VRMC_node_constraint',
  'VRMC_materials_hdr_emissiveMultiplier', 'KHR_materials_unlit', 'KHR_texture_transform',
  'KHR_mesh_quantization', 'KHR_texture_basisu', 'EXT_texture_webp',
  'KHR_materials_specular', 'KHR_materials_ior', 'KHR_materials_transmission',
  'KHR_materials_volume', 'KHR_materials_clearcoat', 'KHR_materials_sheen',
  'KHR_materials_iridescence', 'KHR_materials_anisotropy', 'KHR_materials_emissive_strength',
  'KHR_materials_dispersion', 'KHR_materials_diffuse_transmission', 'EXT_mesh_gpu_instancing'
]);

function compact(model, name, references) {
  if (!model[name]) return;
  const used = new Set(references.map(([object, key]) => object?.[key]));
  const indices = new Map();
  model[name] = model[name].filter((_, index) => {
    if (!used.has(index)) return false;
    indices.set(index, indices.size);
    return true;
  });
  for (const [object, key] of references) {
    if (indices.has(object?.[key])) object[key] = indices.get(object[key]);
  }
  return indices;
}

const refs = (objects, key) => (objects ?? []).map((object) => [object, key]);

function materialTextures(material) {
  const found = [];
  const walk = (value) => {
    if (!value || typeof value !== 'object') return;
    if (Number.isInteger(value.index) && Object.keys(value).every((key) =>
      ['index', 'texCoord', 'extensions', 'extras'].includes(key))) found.push(value);
    for (const child of Object.values(value)) walk(child);
  };
  walk(material);
  return refs(found, 'index');
}

// Preserve VRM node indices for bones and colliders. Compact the tables referenced by the remaining meshes.
export function compactVrm(model, readView, hidden = new Set()) {
  if (model.extensionsUsed?.some((extension) => !supportedExtensions.has(extension))) return null;
  const vrm = model.extensions.VRM;
  const vrm1 = model.extensions.VRMC_vrm;
  // Springs/colliders anchored on removed wardrobe would dangle.
  const secondary = vrm?.secondaryAnimation;
  if (secondary) {
    if (secondary.boneGroups)
      secondary.boneGroups = secondary.boneGroups.filter(({ root }) => !hidden.has(root));
    if (secondary.colliderGroups) {
      secondary.colliderGroups = secondary.colliderGroups
        .map((group) => ({ ...group, colliders: (group.colliders ?? []).filter(({ node }) => !hidden.has(node)) }))
        .filter((group) => group.colliders.length);
    }
  }
  // Node constraints anchored on removed wardrobe would dangle too.
  for (const [index, node] of model.nodes.entries()) {
    const constraint = node.extensions?.VRMC_node_constraint?.constraint;
    if (!constraint) continue;
    const source = constraint.roll?.source ?? constraint.aim?.source ?? constraint.rotation?.source;
    if (hidden.has(index) || hidden.has(source)) delete node.extensions.VRMC_node_constraint;
  }
  const springBone = model.extensions.VRMC_springBone;
  if (springBone) {
    if (springBone.springs)
      springBone.springs = springBone.springs.filter((spring) =>
        !(spring.joints ?? []).some(({ node }) => hidden.has(node)));
    if (springBone.colliders)
      springBone.colliders = springBone.colliders.filter(({ node }) => !hidden.has(node));
  }
  const meshRefs = refs(model.nodes, 'mesh');
  const worn = new Set(meshRefs.map(([node]) => node.mesh));
  if (vrm?.firstPerson?.meshAnnotations) {
    const firstPerson = vrm.firstPerson;
    firstPerson.meshAnnotations = firstPerson.meshAnnotations.filter(({ mesh }) => worn.has(mesh));
    meshRefs.push(...refs(firstPerson.meshAnnotations, 'mesh'));
  }
  for (const group of vrm?.blendShapeMaster?.blendShapeGroups ?? []) {
    if (!group.binds) continue;
    group.binds = group.binds.filter(({ mesh }) => worn.has(mesh));
    meshRefs.push(...refs(group.binds, 'mesh'));
  }
  compact(model, 'meshes', meshRefs);

  const primitives = model.meshes.flatMap(({ primitives }) => primitives);
  const materialRefs = refs(primitives, 'material');
  const usedMaterials = new Set(primitives.map(({ material }) => material));
  if (vrm1?.firstPerson?.meshAnnotations)
    vrm1.firstPerson.meshAnnotations = vrm1.firstPerson.meshAnnotations.filter(({ node }) => model.nodes[node]?.mesh !== undefined);
  for (const group of [
    ...Object.values(vrm1?.expressions?.preset ?? {}), ...Object.values(vrm1?.expressions?.custom ?? {})
  ]) {
    if (group.morphTargetBinds)
      group.morphTargetBinds = group.morphTargetBinds.filter(({ node }) => model.nodes[node]?.mesh !== undefined);
    for (const key of ['materialColorBinds', 'textureTransformBinds']) {
      if (!group[key]) continue;
      group[key] = group[key].filter(({ material }) => usedMaterials.has(material));
      materialRefs.push(...refs(group[key], 'material'));
    }
  }
  const materials = compact(model, 'materials', materialRefs);
  if (vrm?.materialProperties) {
    vrm.materialProperties = vrm.materialProperties.filter((_, index) => materials?.has(index));
    const names = new Set(model.materials.map(({ name }) => name));
    for (const group of vrm.blendShapeMaster?.blendShapeGroups ?? []) {
      if (group.materialValues) group.materialValues = group.materialValues.filter(({ materialName }) => names.has(materialName));
    }
  }

  const textureRefs = (model.materials ?? []).flatMap(materialTextures);
  for (const material of vrm?.materialProperties ?? []) {
    const properties = material.textureProperties ?? {};
    textureRefs.push(...Object.keys(properties).map((key) => [properties, key]));
  }
  compact(model, 'textures', [...textureRefs, [vrm?.meta, 'texture']]);
  const textures = model.textures ?? [];
  compact(model, 'samplers', refs(textures, 'sampler'));
  compact(model, 'images', [
    ...refs(textures, 'source'),
    ...refs(textures.map((texture) => texture.extensions?.KHR_texture_basisu), 'source'),
    ...refs(textures.map((texture) => texture.extensions?.EXT_texture_webp), 'source'),
    [vrm1?.meta, 'thumbnailImage']
  ]);

  const accessors = [...refs(model.skins, 'inverseBindMatrices')];
  for (const primitive of primitives) {
    accessors.push([primitive, 'indices']);
    for (const attributes of [primitive.attributes, ...(primitive.targets ?? [])])
      accessors.push(...Object.keys(attributes).map((key) => [attributes, key]));
  }
  if (model.animations) {
    for (const animation of model.animations) {
      animation.channels = animation.channels.filter(({ target }) =>
        target.path !== 'weights' || model.nodes[target.node]?.mesh !== undefined
      );
      compact(animation, 'samplers', refs(animation.channels, 'sampler'));
      accessors.push(...refs(animation.samplers, 'input'), ...refs(animation.samplers, 'output'));
    }
    model.animations = model.animations.filter(({ channels }) => channels.length);
  }
  compact(model, 'accessors', accessors);
  const views = compact(model, 'bufferViews', [
    ...refs(model.images, 'bufferView'),
    ...refs(model.accessors, 'bufferView'),
    ...refs(model.accessors.map((accessor) => accessor.sparse?.indices), 'bufferView'),
    ...refs(model.accessors.map((accessor) => accessor.sparse?.values), 'bufferView')
  ]);
  const chunks = [];
  let length = 0;
  for (const [original, index] of views) {
    const data = readView(original);
    model.bufferViews[index].byteOffset = length;
    chunks.push(data);
    const pad = (4 - data.byteLength % 4) % 4;
    if (pad) chunks.push(new Uint8Array(pad));
    length += data.byteLength + pad;
  }
  for (const key of ['animations', 'materials', 'textures', 'samplers', 'images']) {
    if (model[key]?.length === 0) delete model[key];
  }
  return { chunks, length };
}
