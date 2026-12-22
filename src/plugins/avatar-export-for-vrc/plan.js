import { cleanCustomValue, customizationMorphs, visibleNodes } from '../avatar-customize/model.js';
import { hairstyleChoice, PARALLEL_HAIR_NODE } from '../avatar-customize/hairstyle.js';

const supportedChoices = new Set(['top', 'bottom', 'eyes', 'hair']);

// The generated bangs choice carries no nodes at runtime (geometry is
// swapped on the Hair node), but the exported VRM keeps both styles as
// separate meshes, so the plan maps each option to its node. The hair
// part toggle must hide both meshes, not just the standard one.
function withHairstyle(definition) {
  const choices = definition.choices.filter(({ id }) => supportedChoices.has(id));
  const isDefault = ['top', 'bottom', 'eyes'].every((id) =>
    definition.choices.some((choice) => choice.id === id));
  const existing = choices.find(({ id }) => id === 'hair');
  if (!isDefault && !existing) return { ...definition, choices };
  if (existing?.options.some(({ nodes }) => nodes?.length))
    return { ...definition, choices };
  const generated = hairstyleChoice();
  const hair = {
    ...generated,
    options: generated.options.map((option) => ({
      ...option,
      nodes: [option.id === 'parallelHair' ? PARALLEL_HAIR_NODE : 'Hair']
    }))
  };
  return {
    ...definition,
    choices: existing ? choices.map((choice) => (choice.id === 'hair' ? hair : choice)) : [...choices, hair],
    toggles: definition.toggles.map((toggle) => toggle.id === 'hair' && !toggle.nodes.includes(PARALLEL_HAIR_NODE)
      ? { ...toggle, nodes: [...toggle.nodes, PARALLEL_HAIR_NODE] }
      : toggle)
  };
}

function combinations(parameters) {
  return parameters.reduce((rows, parameter) =>
    rows.flatMap((row) => parameter.items.map((_, i) => [...row, i])), [[]]);
}

export function createVrcPlan(definition, value, label) {
  definition = withHairstyle(definition);
  const initial = cleanCustomValue(definition, value);
  const choices = definition.choices.map((choice) => ({
    name: 'MetaRoom/Choice/' + choice.id, id: choice.id, label: label('choice', choice),
    items: choice.options.map((option) => ({ id: option.id, label: label('option', option) })),
    initial: choice.options.findIndex(({ id }) => id === (initial.choices[choice.id] ?? choice.value))
  }));
  const toggles = definition.toggles.map((toggle) => ({
    name: 'MetaRoom/Part/' + toggle.id, id: toggle.id, label: label('toggle', toggle), toggle: true,
    items: [{ id: 'off' }, { id: 'on' }], initial: Number(!initial.hidden.includes(toggle.id))
  }));
  const groups = new Map();
  const groupFor = (parameters) => {
    const key = parameters.map(({ name }) => name).join('|');
    if (!groups.has(key)) groups.set(key, { parameters, nodes: [], shapes: [] });
    return groups.get(key);
  };
  for (const node of visibleNodes(definition, initial).keys()) {
    const upstream = new Set(definition.choices.flatMap(({ options }) =>
      options.filter(({ covers }) => covers?.includes(node)).flatMap(({ nodes = [] }) => nodes)
    ));
    const parents = definition.choices.flatMap(({ options }, i) => options.some(({ nodes = [], covers = [] }) =>
      covers.includes(node) || nodes.some((name) => name === node || upstream.has(name))) ? [choices[i]] : []);
    const switches = definition.toggles.flatMap(({ nodes, covers = [] }, i) =>
      [...nodes, ...covers].some((name) => name === node || upstream.has(name)) ? [toggles[i]] : []);
    groupFor([...parents, ...switches]).nodes.push(node);
  }
  const shapes = new Set(definition.choices.flatMap(({ options }) =>
    options.flatMap(({ morphs }) => Object.keys(morphs ?? {}))
  ));
  for (const shape of shapes) {
    groupFor(definition.choices.flatMap(({ options }, i) =>
      options.some(({ morphs }) => Object.hasOwn(morphs ?? {}, shape)) ? [choices[i]] : [])).shapes.push(shape);
  }
  const layers = [...groups.values()].map(({ parameters, nodes, shapes }) => ({
    names: parameters.map(({ name }) => name), nodes, shapes,
    states: combinations(parameters).map((values) => {
      const settings = { ...initial, choices: { ...initial.choices }, hidden: [...initial.hidden] };
      for (const [i, parameter] of parameters.entries()) {
        if (parameter.toggle) {
          settings.hidden = settings.hidden.filter((id) => id !== parameter.id);
          if (!values[i]) settings.hidden.push(parameter.id);
        } else settings.choices[parameter.id] = parameter.items[values[i]].id;
      }
      const visibility = visibleNodes(definition, settings);
      const morphs = customizationMorphs(definition, settings.choices);
      return {
        values, active: nodes.map((node) => visibility.get(node) ?? true),
        weights: shapes.map((shape) => morphs[shape] ?? 0),
        initial: values.every((value, i) => value === parameters[i].initial)
      };
    })
  }));
  return { parameters: [...choices, ...toggles], layers };
}

export async function createVrcInput({ source, value, definition, name, label, encodeTexture }) {
  const { exportCustomizedVrm } = await import('../avatar-customize/vrm-export.js');
  const model = await exportCustomizedVrm(await source.arrayBuffer(), value, { preserveChoices: true, encodeTexture });
  const bytes = new Uint8Array(await model.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x4000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x4000));
  return { version: 1, name, vrm: btoa(binary), ...createVrcPlan(definition, value, label) };
}
