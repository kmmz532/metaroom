// Minimal plugin example: a reusable plugin built only on the public
// context surface (hooks). Copy this shape for your own plugin.
export default function counterPlugin() {
  return {
    id: 'example.counter',
    manifest: {
      id: 'example.counter',
      version: '0.1.0',
      requires: { metaroomApi: '^2.0.0', plugins: [] }
    },
    setup(context) {
      let ticks = 0;
      context.hooks.on('simulation:tick', () => { ticks++; });
      return { ticks: () => ticks };
    }
  };
}
