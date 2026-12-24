// Minimal plugin example: places the shared counter through the public context.
import { Counter } from './device.js';

export default function counterPlugin({ position = { x: 0, y: 1, z: 0 } } = {}) {
  return {
    id: 'example.counter',
    manifest: {
      id: 'example.counter',
      version: '0.1.0',
      requires: { metaroomApi: '^2.0.0', plugins: [] }
    },
    setup({ entities }) {
      const counter = new Counter();
      entities.place('example.counter', counter, { position, label: 'Counter' });
      return { count: () => counter.state.count };
    }
  };
}
