// Fambia Factory's gameplay systems live here; its room module owns only the world.
const REGISTRIES = [
  'fambia-item',
  'fambia-recipe',
  'fambia-machine',
  'fambia-conveyor',
  'fambia-power',
  'fambia-storage',
  'fambia-logistics',
  'fambia-factory'
];

// A tiny starter chain gives the factory something concrete to grow from.
// Definitions stay data-only so simulation rules can evolve independently.
const STARTER_ITEMS = {
  'raw-ore': { label: 'Raw Ore', stackSize: 100, category: 'resource' },
  'metal-ingot': { label: 'Metal Ingot', stackSize: 100, category: 'material' },
  'metal-plate': { label: 'Metal Plate', stackSize: 100, category: 'component' }
};

const STARTER_RECIPES = {
  'smelt-ore': {
    label: 'Smelt Ore',
    inputs: [{ item: 'raw-ore', amount: 2 }],
    outputs: [{ item: 'metal-ingot', amount: 1 }],
    duration: 3,
    machine: 'furnace'
  },
  'press-plate': {
    label: 'Press Plate',
    inputs: [{ item: 'metal-ingot', amount: 1 }],
    outputs: [{ item: 'metal-plate', amount: 1 }],
    duration: 2,
    machine: 'press'
  }
};

const STARTER_MACHINES = {
  furnace: { label: 'Furnace', accepts: ['smelt-ore'], power: 2 },
  press: { label: 'Press', accepts: ['press-plate'], power: 3 }
};

export default function fambiaFactory() {
  return {
    id: 'fambia-factory',
    setup(context) {
      for (const name of REGISTRIES) context.defineRegistry(name);
      const registries = Object.fromEntries(REGISTRIES.map(name => [name, context.registry(name)]));

      for (const [id, definition] of Object.entries(STARTER_ITEMS))
        context.register('fambia-item', id, definition);
      for (const [id, definition] of Object.entries(STARTER_RECIPES))
        context.register('fambia-recipe', id, definition);
      for (const [id, definition] of Object.entries(STARTER_MACHINES))
        context.register('fambia-machine', id, definition);

      const getDefinitions = () => ({
        items: registries['fambia-item'].entries().map(([id, definition]) => ({ id, ...definition })),
        recipes: registries['fambia-recipe'].entries().map(([id, definition]) => ({ id, ...definition })),
        machines: registries['fambia-machine'].entries().map(([id, definition]) => ({ id, ...definition }))
      });

      // Shared entry point for small gameplay systems. Consumers receive live registry reads.
      context.register('fambia-factory', 'systems', {
        registries,
        getDefinitions,
        getItem: id => registries['fambia-item'].get(id),
        getRecipe: id => registries['fambia-recipe'].get(id),
        getMachine: id => registries['fambia-machine'].get(id)
      });

      return {
        registries,
        getDefinitions,
        getItem: id => registries['fambia-item'].get(id),
        getRecipe: id => registries['fambia-recipe'].get(id),
        getMachine: id => registries['fambia-machine'].get(id)
      };
    }
  };
}
