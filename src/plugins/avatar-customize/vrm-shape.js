import { customizationMorphs, visibleNodes } from '../../avatar/appearance-model.js';

function floatPositions(model, index, readView, output, weight = 1) {
  const accessor = model.accessors[index];
  const add = (data, offset, vertex) => {
    for (let axis = 0; axis < 3; axis++) output[vertex * 3 + axis] += data.getFloat32(offset + axis * 4, true) * weight;
  };
  const viewOf = (id) => {
    const bytes = readView(id);
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  };
  if (accessor.bufferView !== undefined) {
    const view = viewOf(accessor.bufferView);
    const stride = model.bufferViews[accessor.bufferView].byteStride || 12;
    for (let vertex = 0; vertex < accessor.count; vertex++)
      add(view, (accessor.byteOffset ?? 0) + vertex * stride, vertex);
  }
  const sparse = accessor.sparse;
  if (sparse) {
    const indices = viewOf(sparse.indices.bufferView);
    const values = viewOf(sparse.values.bufferView);
    const readIndex = { 5121: ['getUint8', 1], 5123: ['getUint16', 2], 5125: ['getUint32', 4] };
    const [method, size] = readIndex[sparse.indices.componentType];
    for (let i = 0; i < sparse.count; i++) {
      const vertex = indices[method]((sparse.indices.byteOffset ?? 0) + i * size, true);
      if (accessor.bufferView !== undefined) {
        const dense = viewOf(accessor.bufferView);
        const stride = model.bufferViews[accessor.bufferView].byteStride || 12;
        const offset = (accessor.byteOffset ?? 0) + vertex * stride;
        for (let axis = 0; axis < 3; axis++) output[vertex * 3 + axis] -= dense.getFloat32(offset + axis * 4, true) * weight;
      }
      add(values, (sparse.values.byteOffset ?? 0) + i * 12, vertex);
    }
  }
}

function bakePositions(model, mesh, choices, readView, append) {
  if (!choices.length) return;
  for (const primitive of mesh.primitives) {
    const source = primitive.attributes.POSITION;
    const accessor = model.accessors[source];
    const output = new Float32Array(accessor.count * 3);
    floatPositions(model, source, readView, output);
    for (const [index, weight] of choices) {
      const position = primitive.targets?.[index]?.POSITION;
      if (position !== undefined) floatPositions(model, position, readView, output, weight);
    }
    // Bake normal/tangent deltas too, or shading stays on the old shape.
    for (const attribute of ['NORMAL', 'TANGENT']) {
      const base = primitive.attributes[attribute];
      if (base === undefined) continue;
      const components = attribute === 'TANGENT' ? 4 : 3;
      const values = new Float32Array(accessor.count * components);
      const read = (index, weight) => {
        const acc = model.accessors[index];
        const view = readView(acc.bufferView);
        const data = new DataView(view.buffer, view.byteOffset, view.byteLength);
        const stride = model.bufferViews[acc.bufferView].byteStride || components * 4;
        for (let vertex = 0; vertex < acc.count; vertex++)
          for (let axis = 0; axis < components; axis++)
            values[vertex * components + axis] +=
              data.getFloat32((acc.byteOffset ?? 0) + vertex * stride + axis * 4, true) * weight;
      };
      read(base, 1);
      for (const [index, weight] of choices) {
        const delta = primitive.targets?.[index]?.[attribute];
        if (delta !== undefined) read(delta, weight);
      }
      for (let vertex = 0; vertex < accessor.count; vertex++) {
        const length = Math.hypot(values[vertex * components], values[vertex * components + 1],
          values[vertex * components + 2]) || 1;
        for (let axis = 0; axis < 3; axis++) values[vertex * components + axis] /= length;
      }
      primitive.attributes[attribute] = model.accessors.length;
      model.accessors.push({ componentType: 5126, count: accessor.count,
        type: components === 4 ? 'VEC4' : 'VEC3',
        bufferView: append(new Uint8Array(values.buffer), 34962) });
    }
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < output.length; i++) {
      const axis = i % 3;
      min[axis] = Math.min(min[axis], output[i]);
      max[axis] = Math.max(max[axis], output[i]);
    }
    primitive.attributes.POSITION = model.accessors.length;
    model.accessors.push({ componentType: 5126, count: accessor.count, type: 'VEC3', min, max,
      bufferView: append(new Uint8Array(output.buffer), 34962) });
  }
}

export function applyShape(model, definition, value, readView, append) {
  const visible = visibleNodes(definition, value);
  const morphs = customizationMorphs(definition, value.choices);
  const bound = new Map();
  const addBind = (mesh, index) => {
    if (!bound.has(mesh)) bound.set(mesh, new Set());
    bound.get(mesh).add(index);
  };
  for (const group of model.extensions.VRM?.blendShapeMaster?.blendShapeGroups ?? [])
    for (const { mesh, index } of group.binds ?? []) addBind(mesh, index);
  const expressions = model.extensions.VRMC_vrm?.expressions;
  for (const group of [...Object.values(expressions?.preset ?? {}), ...Object.values(expressions?.custom ?? {})])
    for (const { node, index } of group.morphTargetBinds ?? []) addBind(model.nodes[node].mesh, index);
  const animated = new Set((model.animations ?? []).flatMap(({ channels }) =>
    channels.filter(({ target }) => target.path === 'weights').map(({ target }) => model.nodes[target.node]?.mesh)
  ));
  const nodesByMesh = new Map();
  // Hidden nodes hide their whole subtree, or child decorations survive.
  const hidden = new Set();
  const hideSubtree = (index) => {
    if (hidden.has(index)) return;
    hidden.add(index);
    for (const child of model.nodes[index].children ?? []) hideSubtree(child);
  };
  model.nodes.forEach((node, index) => {
    if (visible.get(node.name) === false) hideSubtree(index);
  });
  // Leave node indices intact for the humanoid, springs and collider references.
  for (const [index, node] of model.nodes.entries()) {
    if (node.mesh === undefined) continue;
    if (hidden.has(index)) {
      delete node.mesh;
      delete node.skin;
      delete node.weights;
    } else {
      if (!nodesByMesh.has(node.mesh)) nodesByMesh.set(node.mesh, []);
      nodesByMesh.get(node.mesh).push(node);
    }
  }
  for (const [meshIndex, nodes] of nodesByMesh) {
    const mesh = model.meshes[meshIndex];
    const names = mesh.extras?.targetNames;
    if (!names?.some((name) => Object.hasOwn(morphs, name))) continue;
    const isFloatVec3 = (index) => {
      const accessor = model.accessors[index];
      return accessor?.componentType === 5126 && accessor.type === 'VEC3';
    };
    // Bake unbound position-only choices into the rest mesh. Some importers discard initial weights.
    const baked = new Map();
    const compressed = mesh.primitives.some((p) =>
      p.extensions?.KHR_draco_mesh_compression || p.extensions?.EXT_meshopt_compression);
    if (!animated.has(meshIndex) && !compressed &&
        mesh.primitives.every((p) => isFloatVec3(p.attributes.POSITION))) {
      for (const [index, name] of names.entries()) {
        if (!Object.hasOwn(morphs, name) || !morphs[name] || bound.get(meshIndex)?.has(index)) continue;
        if (mesh.primitives.every((p) => Object.entries(p.targets?.[index] ?? {})
          .every(([attribute, accessor]) =>
            ['POSITION', 'NORMAL', 'TANGENT'].includes(attribute) &&
            (attribute === 'POSITION' ||
              (model.accessors[accessor]?.bufferView !== undefined && !model.accessors[accessor]?.sparse)) &&
            (attribute === 'TANGENT'
              ? model.accessors[accessor]?.componentType === 5126 && model.accessors[accessor]?.type === 'VEC4'
              : isFloatVec3(accessor)))))
          baked.set(index, morphs[name]);
      }
    }
    bakePositions(model, mesh, [...baked], readView, append);
    const weights = (previous) => names.map((name, i) =>
      baked.has(i) ? 0 : Object.hasOwn(morphs, name) ? morphs[name] : (previous?.[i] ?? 0)
    );
    mesh.weights = weights(mesh.weights);
    for (const node of nodes) node.weights = weights(node.weights ?? mesh.weights);
    if (baked.size) {
      // Drop baked targets so their data does not linger or reapply.
      const keep = names.map((_, i) => i).filter((i) => !baked.has(i));
      const remap = new Map(keep.map((old, next) => [old, next]));
      for (const primitive of mesh.primitives)
        if (primitive.targets) primitive.targets = keep.map((i) => primitive.targets[i]);
      mesh.extras.targetNames = keep.map((i) => names[i]);
      mesh.weights = keep.map((i) => mesh.weights[i]);
      for (const node of nodes) node.weights = keep.map((i) => node.weights[i]);
      for (const group of model.extensions.VRM?.blendShapeMaster?.blendShapeGroups ?? [])
        for (const bind of group.binds ?? [])
          if (bind.mesh === meshIndex && remap.has(bind.index)) bind.index = remap.get(bind.index);
      for (const group of [...Object.values(expressions?.preset ?? {}), ...Object.values(expressions?.custom ?? {})])
        for (const bind of group.morphTargetBinds ?? [])
          if (model.nodes[bind.node]?.mesh === meshIndex && remap.has(bind.index))
            bind.index = remap.get(bind.index);
    }
  }
  return hidden;
}
