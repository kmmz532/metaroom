// The caller supplies the Quarks module so the core has no mandatory VFX dependency.
export function createVfx(group, quarks) {
  const renderer = new quarks.BatchedRenderer();
  group.add(renderer);
  const systems = new Set();
  return {
    add(options, position, rotation) {
      const system = new quarks.ParticleSystem(options);
      if (position) system.emitter.position.copy(position);
      if (rotation) system.emitter.rotation.copy(rotation);
      group.add(system.emitter);
      renderer.addSystem(system);
      systems.add(system);
      return system;
    },
    update(dt) {
      renderer.update(Math.max(0, Math.min(dt, 0.05)));
    },
    dispose() {
      for (const system of systems) {
        renderer.deleteSystem(system);
        system.emitter.removeFromParent();
        system.dispose?.();
      }
      systems.clear();
      renderer.removeFromParent();
    }
  };
}
