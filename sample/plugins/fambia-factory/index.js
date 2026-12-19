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

export default function fambiaFactory() {
  return {
    id: 'fambia-factory',
    setup(context) {
      for (const name of REGISTRIES) context.defineRegistry(name);
      const registries = Object.fromEntries(REGISTRIES.map(name => [name, context.registry(name)]));

      // Shared entry point for small gameplay systems. Definitions are data;
      // simulation and presentation can be added incrementally by later tasks.
      context.register('fambia-factory', 'systems', {
        registries,
        getDefinitions() {
          return Object.fromEntries(REGISTRIES.map(name => [name, registries[name].values()]));
        }
      });
    }
  };
}
