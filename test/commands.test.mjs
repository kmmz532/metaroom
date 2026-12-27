import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand, createCommandRouter } from '../src/plugins/command/router.js';
import { registerBuiltins } from '../src/plugins/command/builtins.js';
import { createHooks } from '../src/plugins.js';

function fixture() {
  const commands = new Map();
  const emoteDefs = new Map([['wave', { label: 'Wave' }], ['clap', { label: 'Clap' }]]);
  const plugins = new Map();
  const runs = [];
  const replies = [];
  const hooks = createHooks();
  const list = () => [...commands].map(([id, def]) => ({ ...def, id })).sort((a, b) => a.id.localeCompare(b.id));
  const t = (key, args) => args ? key + ':' + JSON.stringify(args) : key;
  const context = {
    t, hooks,
    registry: (id) => id === 'emote' ? emoteDefs : new Map(),
    plugin: (id) => plugins.get(id),
    input: { controls: { run(id) { runs.push(id); return true; } } },
    player: { group: { position: { x: 1, y: 0, z: -2 } }, playEmote(id) { runs.push(id); } }
  };
  registerBuiltins(context, (id, def) => commands.set(id, def), list);
  const router = createCommandRouter({ list, t });
  const execute = (text) => router.execute(text, { reply: (message, options) => replies.push({ message, options }) });
  return { commands, plugins, context, runs, replies, router, execute, hooks };
}

test('slash commands consume input, escaped and regular chat are returned unchanged', () => {
  const { execute, runs, replies } = fixture();
  assert.deepEqual(parseCommand('/VIEW first'), { kind: 'command', name: 'view', args: 'first' });
  assert.equal(execute('//hello'), '/hello');
  assert.equal(execute('hello /world'), 'hello /world');
  assert.equal(execute('/view'), null);
  assert.equal(execute('/unknown'), null);
  assert.match(replies.at(-1).message, /command.unknown/);
  assert.equal(execute('/jump extra'), null);
  assert.deepEqual(runs, ['cycleView']);
});
test('command completion supports names, arguments and escaping', () => {
  const { router } = fixture();
  assert.deepEqual(router.suggestions('/vie').map((x) => x.completion), ['/view ']);
  assert.deepEqual(router.suggestions('/view s').map((x) => x.completion), ['/view second']);
  assert.deepEqual(router.suggestions('/emote w').map((x) => x.completion), ['/emote wave']);
  assert.deepEqual(router.suggestions('//v'), []);
  assert.equal(router.suggestions('/view ').length, 3);
  assert.deepEqual(router.suggestions('/join AB').map((x) => [x.label, x.hint]), [['/join command.arg.join', true]]);
});
test('standard controls are reused and honor input restrictions', () => {
  const { execute, runs, replies, hooks } = fixture();
  execute('/view first');
  execute('/view 3');
  execute('/sit');
  execute('/view sideways');
  hooks.filter('input:command', (ok, id) => ok && id !== 'jump');
  execute('/jump');
  assert.deepEqual(runs, ['firstView', 'thirdView', 'sit']);
  assert.equal(replies.at(-1).message, 'command.unavailable');
});
test('emotes are resolved from the actual emote registry, not arbitrary action IDs', () => {
  const { execute, runs, replies } = fixture();
  execute('/wave');
  execute('/emote clap');
  execute('/emote hidden-game-action');
  execute('/point');
  assert.deepEqual(runs, ['wave', 'clap']);
  assert.equal(replies.at(-1).message, 'command.unavailable');
  execute('/emote');
  assert.equal(replies.at(-1).options.open, true);
});
test('portal uses existing reach and rule checks and volume validates ranges', () => {
  const { execute, plugins, replies, runs } = fixture();
  let volume = 0.5;
  plugins.set('audio', { volume: () => volume, setVolume: (v) => { volume = v; } });
  plugins.set('portal', { use(id) { runs.push(id); return false; } });
  execute('/portal far');
  assert.deepEqual(runs, ['far']);
  assert.equal(replies.at(-1).message, 'command.unavailable');
  execute('/volume 75');
  assert.equal(volume, 0.75);
  execute('/volume 101');
  execute('/volume -5');
  assert.equal(volume, 0.75);
  assert.match(replies.at(-1).message, /command.usage.volume/);
});
test('optional chat functions are unavailable without chat and use its actual API when present', () => {
  const { execute, plugins, replies } = fixture();
  execute('/clear');
  assert.equal(replies.at(-1).message, 'command.unavailable');
  let cleared = false;
  let names = true;
  plugins.set('chat', { overlay: { clear() { cleared = true; } }, display: { get: () => names, set: (_id, value) => { names = value; } } });
  execute('/names off');
  assert.equal(names, false);
  execute('/names toggle');
  assert.equal(names, true);
  execute('/clear');
  assert.equal(cleared, true);
});
test('help displays names and command errors do not leak to chat', async () => {
  const { commands, execute, replies } = fixture();
  execute('/help view');
  assert.match(replies.at(-1).message, /^\/view/);
  commands.set('fail', { description: 'Fail', run() { throw new Error('fail'); } });
  commands.set('asyncfail', { description: 'Async fail', async run() { throw new Error('fail'); } });
  assert.equal(execute('/fail'), null);
  assert.equal(replies.at(-1).message, 'command.failed');
  assert.equal(execute('/asyncfail'), null);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(replies.at(-1).message, 'command.failed');
});

test('speed changes reuse the game rule and only supported levels are accepted', () => {
  const { execute, context, hooks, replies } = fixture();
  const movement = { SPEED_LEVELS: ['slow', 'walk', 'run'].map((label) => ({ label })), state: { speedLevel: 1 }, setSpeedLevel(i) { this.state.speedLevel = i; } };
  context.player.movement = movement;
  execute('/speed 3');
  assert.equal(movement.state.speedLevel, 2);
  execute('/speed 6');
  assert.equal(movement.state.speedLevel, 2);
  hooks.filter('player:speed-selection-enabled', () => false);
  execute('/speed 1');
  assert.equal(movement.state.speedLevel, 2);
  assert.equal(replies.at(-1).message, 'command.unavailable');
});

test('複数段の引数は、入力中の引数に合わせて候補を出す', () => {
  const router = createCommandRouter({
    t: (key) => key,
    list: () => [{ id: 'x', acceptsArgs: true, suggest: (args) => (args.includes(' ') ? [{ id: 'set on' }, { id: 'set off' }] : [{ id: 'set ' }]) }]
  });
  assert.deepEqual(router.suggestions('/x s').map((item) => item.completion), ['/x set ']);
  assert.deepEqual(router.suggestions('/x set of').map((item) => item.completion), ['/x set off']);
});
