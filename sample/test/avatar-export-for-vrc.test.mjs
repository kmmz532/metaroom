import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createVrcInput, createVrcPlan } from '../../src/plugins/avatar-export-for-vrc/plan.js';
import { customizationMorphs, visibleNodes } from '../../src/plugins/avatar-customize/model.js';

function readModel(bytes) {
  return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
}

test('VRChat plan matches the wardrobe and eye controls after switching and keeps alternate meshes', async () => {
  const bytes = await readFile(new URL('../avatars/voxel.vrm', import.meta.url));
  const model = readModel(bytes);
  const source = model.extras.customize;
  const value = { choices: { top: 'kimono', bottom: 'hakamaPants', eyes: 'narrower' }, hidden: ['ears'] };
  const label = (_, item) => item.id;
  const plan = createVrcPlan(source, value, label);
  const parameters = new Map(plan.parameters.map((parameter) => [parameter.name, parameter]));
  const initial = new Map(plan.parameters.map((parameter) => [parameter.name, parameter.initial]));
  const expected = (settings) => ({
    visible: visibleNodes(source, settings), morphs: customizationMorphs(source, settings.choices)
  });
  function verify(values) {
    const settings = { choices: {}, hidden: [] };
    for (const [name, index] of values) {
      const parameter = parameters.get(name);
      if (parameter.toggle) {
        if (!index) settings.hidden.push(parameter.id);
      } else settings.choices[parameter.id] = parameter.items[index].id;
    }
    const { visible, morphs } = expected(settings);
    for (const layer of plan.layers) {
      const state = layer.states.find((row) => row.values.every((index, i) => values.get(layer.names[i]) === index));
      assert.deepEqual(state.active, layer.nodes.map((node) => visible.get(node)), layer.nodes.join(', '));
      assert.deepEqual(state.weights, layer.shapes.map((shape) => morphs[shape] ?? 0), layer.shapes.join(', '));
    }
  }
  verify(initial);
  // Try each supported combination of upper and lower clothing, eye shape, and toggles
  // that can change whether an outfit or its covered parts should be displayed.
  const dimensions = plan.parameters.filter(({ id, toggle }) => !toggle || ['jacket', 'shirt', 'bottom', 'shoes', 'legs', 'skin', 'socks'].includes(id));
  function walk(values, i) {
    const parameter = dimensions[i];
    if (!parameter) return verify(values);
    for (const index of parameter.items.keys()) {
      values.set(parameter.name, index);
      walk(values, i + 1);
    }
  }
  walk(new Map(initial), 0);

  const bundle = await createVrcInput({ source: new Blob([bytes]), value, definition: source, name: 'Voxel', label });
  const exported = readModel(Buffer.from(bundle.vrm, 'base64'));
  assert.ok(exported.nodes.some(({ name, mesh }) => name === 'Jacket' && Number.isInteger(mesh)));
  assert.ok(exported.nodes.some(({ name, mesh }) => name === 'Kimono' && Number.isInteger(mesh)));
  assert.ok(exported.meshes.find(({ name }) => name === 'Face').extras.targetNames.includes('eyes_narrower'));
  assert.equal(bundle.layers.filter(({ states }) => states.filter(({ initial }) => initial).length !== 1).length, 0);
});
