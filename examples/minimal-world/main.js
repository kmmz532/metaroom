// Entry point: creates the app, the player and the plugins, then starts rendering.
import 'metaroom/bundle.css';
import { createMetaroom, createPlayer } from 'metaroom';
import multiplayer from 'metaroom/plugins/multiplayer';
import counterPlugin from './plugin.js';

const app = createMetaroom({ title: 'My World' });
app.addFloor({ size: [10, 10], color: 0x334155 });
app.addCylinder({ radius: 0.3, height: 0.9, position: [0, 0.45, -2], color: 0x39d5ff });

createPlayer(app);
app.host.use(counterPlugin({ position: [0, 1, -2] }));
app.host.use(multiplayer({ idPrefix: 'my-world-' }));
// Press E to use the nearby object (a right click or a tap on the prompt also works).
app.host.registries.register('keybind', 'interact', { key: 'KeyE', label: '操作' });
app.start();
