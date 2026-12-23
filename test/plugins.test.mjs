import assert from 'node:assert/strict';
import test from 'node:test';
import { createHooks, createPluginHost, loadPlugins } from '../src/plugins.js';

test('a stale unregister function never removes a new registration of the same value', () => {
  const host = createPluginHost();
  const value = {};
  const events = [];
  host.hooks.on('registry:interactable', event => events.push(event.action));
  const registry = host.registries.of('interactable');
  const off = host.registries.register('interactable', 'item', value);
  const first = registry.registration('item');
  off();
  const offNext = host.registries.register('interactable', 'item', value);
  assert.notEqual(registry.registration('item'), first);
  off();
  assert.equal(registry.get('item'), value);
  assert.deepEqual(events, ['add', 'remove', 'add']);
  offNext();
  assert.deepEqual(events, ['add', 'remove', 'add', 'remove']);
});

test('プラグインの setup に context を渡し、戻り値を保持する', () => {
  const host = createPluginHost({ render: { scene: 'scene' }, measure: () => {}, settingsUi: {}, menuUi: {} });
  let received;
  host.use({
    id: 'sample',
    setup(context) {
      received = context;
      return { value: 1 };
    }
  });
  assert.equal(received.render.scene, 'scene');
  assert.equal(received.measure, undefined, 'internal services do not leak into context');
  assert.equal(received.settingsUi, undefined);
  assert.equal(received.menuUi, undefined);
  assert.equal(received.host, undefined);
  assert.deepEqual(host.plugins.get('sample'), { value: 1 });
});


test('legacy per-frame listeners preserve continuous updates unless they opt into an activity predicate', () => {
  const host = createPluginHost();
  let active = false;
  const offLegacy = host.hooks.on('frame', () => {});
  const offConditional = host.hooks.on('frame', () => {}, { active: () => active });
  assert.equal(host.hooks.needsContinuous('frame'), true, 'legacy listeners fail safe');
  offLegacy();
  assert.equal(host.hooks.needsContinuous('frame'), false);
  active = true;
  assert.equal(host.hooks.needsContinuous('frame'), true);
  active = false;
  assert.equal(host.hooks.needsContinuous('frame'), false);
  offConditional();
  assert.equal(host.hooks.needsContinuous('frame'), false);
});

test('invalid activity predicates are rejected and predicate errors fail safe', () => {
  const host = createPluginHost();
  assert.throws(() => host.hooks.on('frame', () => {}, { active: true }), TypeError);
  host.hooks.on('frame', () => {}, { active: () => { throw new Error('broken predicate'); } });
  assert.equal(host.hooks.needsContinuous('frame'), true);
});

test('continuous hook diagnostics identify the owning plugin and legacy listeners', () => {
  const host = createPluginHost();
  let active = false;
  host.use({
    id: 'lobby-animation',
    setup(context) {
      context.hooks.on('frame', () => {}, { active: () => active });
    }
  });
  assert.deepEqual(host.hooks.continuousListeners('frame'), []);
  active = true;
  assert.deepEqual(host.hooks.continuousListeners('frame'), [
    { owner: 'lobby-animation', legacy: false }
  ]);
  host.hooks.on('frame', () => {});
  assert.deepEqual(host.hooks.continuousListeners('frame'), [
    { owner: 'lobby-animation', legacy: false },
    { owner: 'core', legacy: true }
  ]);
  host.unload('lobby-animation');
  assert.deepEqual(host.hooks.continuousListeners('frame'), [
    { owner: 'core', legacy: true }
  ]);
});

test('render activity leases are released when their plugin unloads', () => {
  const active = new Set();
  let nextId = 0;
  const invalidations = [];
  const host = createPluginHost({
    invalidate: () => invalidations.push('render'),
    keepRendering(reason) {
      const id = ++nextId;
      active.add(id);
      return () => active.delete(id);
    }
  });
  host.use({
    id: 'animated',
    setup(context) {
      context.invalidate();
      context.keepRendering('test-animation');
    }
  });
  assert.deepEqual(invalidations, ['render']);
  assert.equal(active.size, 1);
  host.unload('animated');
  assert.equal(active.size, 0);
});

test('同じ id のプラグインは登録できない', () => {
  const host = createPluginHost();
  host.use({ id: 'a', setup() {} });
  assert.throws(() => host.use({ id: 'a', setup() {} }));
  assert.throws(() => host.use({ setup() {} }));
});

test('通知を受け取り、取り消せる', () => {
  const host = createPluginHost();
  const calls = [];
  host.use({
    id: 'a',
    setup(context) {
      const off = context.hooks.on('frame', (dt) => calls.push(dt));
      context.hooks.on('frame', () => off());
    }
  });
  host.events.emit('frame', 0.1);
  host.events.emit('frame', 0.2);
  assert.deepEqual(calls, [0.1]);
});

test('メニュー・共有状態を登録できる', () => {
  const host = createPluginHost();
  host.use({
    id: 'furniture',
    setup(context) {
      context.menu.add('tools', { label: '家具配置' });
      context.shared.define('furniture', { read: () => 1, apply() {} });
    }
  });
  assert.deepEqual(
    host.menu.list('tools').map((item) => item.label),
    ['家具配置']
  );
  assert.deepEqual(host.shared.keys(), ['furniture']);
  assert.equal(host.shared.get('furniture').validate(), true);
  assert.throws(() => host.shared.get('x').read());
});

test('shared.value は宣言形で共有でき、不正値は理由付きで弾く', () => {
  const host = createPluginHost();
  const seen = [];
  let handle;
  host.use({ id: 'p', setup(context) {
    handle = context.shared.value('lamp', { initial: true, validate: (v) => typeof v === 'boolean', onChange: (v) => seen.push(v) });
  } });
  assert.equal(handle.get(), true);
  handle.set(false);
  assert.deepEqual(seen, [false]);
  assert.equal(host.shared.get('lamp').read(), false);
  host.shared.get('lamp').apply(true);
  assert.equal(handle.get(), true);
  assert.throws(() => handle.set('yes'), /不正/);
  host.unload('p');
  assert.deepEqual(host.shared.keys(), []);
});

test('shared.value は lock/accept を持ち、同じ値では onChange せず、宣言ミスを弾く', () => {
  const host = createPluginHost();
  const seen = [];
  const handle = host.shared.value('door', {
    initial: 0,
    validate: (v) => Number.isInteger(v),
    accept: (v) => v >= 0,
    lock: true,
    onChange: (v, source) => seen.push([v, source])
  });
  handle.set(0);
  assert.deepEqual(seen, []);
  handle.set(1);
  host.shared.get('door').apply(1);
  host.shared.get('door').apply(2);
  assert.deepEqual(seen, [[1, 'local'], [2, 'remote']]);
  assert.equal(host.shared.get('door').lock, true);
  assert.equal(host.shared.get('door').accept(-1), false);
  assert.throws(() => host.shared.value('x', { initial: 'a', validate: (v) => typeof v === 'number' }), /初期値/);
  assert.throws(() => host.shared.value('y', { initial: 0, onChnage() {} }), /不明な項目 onChnage/);
  assert.throws(() => host.shared.define('z', { read: () => 0, apply() {}, bogus: 1 }), /不明な項目 bogus/);
  assert.throws(() => host.shared.define('w', { read: () => 0 }), /read と apply/);
  handle.dispose();
});

test('shared.value は get で値の持ち主が別にある場合も宣言形で書ける', () => {
  const host = createPluginHost();
  let owner = 3;
  const seen = [];
  const handle = host.shared.value('basket', {
    get: () => owner,
    validate: (v) => Number.isInteger(v) && v >= 0,
    onChange: (v, source) => { owner = v; seen.push([v, source]); }
  });
  owner = 2; // 持ち主側で直接変わっても、送る値は現在値を読む
  assert.equal(host.shared.get('basket').read(), 2);
  assert.equal(handle.get(), 2);
  host.shared.get('basket').apply(2); // 現在値と同じなら onChange しない
  host.shared.get('basket').apply(5);
  handle.set(5);
  handle.set(1);
  assert.deepEqual(seen, [[5, 'remote'], [1, 'local']]);
  const arrivals = [];
  const ball = host.shared.value('ball', {
    get: () => owner,
    equal: (a, b) => Math.abs(a - b) < 0.5,
    notifyOnEqual: true,
    onChange: (v) => arrivals.push(v)
  });
  host.shared.get('ball').apply(owner); // 同じ値でも「届いたこと」で分岐する持ち主には通知する
  assert.deepEqual(arrivals, [owner]);
  ball.dispose();
  assert.throws(() => host.shared.value('both', { initial: 0, get: () => 0 }), /両方/);
  assert.throws(() => host.shared.value('bad', { get: 0 }), /関数/);
  handle.dispose();
});

test('フックは優先度順に呼び、filter は値を書き換え、guard は取りやめを判定する', () => {
  const host = createPluginHost();
  const order = [];
  host.hooks.on('frame', () => order.push('b'));
  host.hooks.on('frame', () => order.push('a'), { priority: -1 });
  host.hooks.on('frame', () => order.push('once'), { once: true });
  host.hooks.emit('frame');
  host.hooks.emit('frame');
  assert.deepEqual(order, ['a', 'b', 'once', 'a', 'b']);
  host.hooks.filter('speed', (v) => v * 2);
  host.hooks.filter('speed', (v) => v + 1, { priority: -1 });
  assert.equal(host.hooks.applyFilters('speed', 1), 4);
  assert.equal(host.hooks.check('sit'), true);
  const off = host.hooks.guard('sit', (seat) => seat !== 'locked');
  assert.equal(host.hooks.check('sit', 'locked'), false);
  off();
  assert.equal(host.hooks.check('sit', 'locked'), true);
});

test('register で登録し、registry で引き、通知を受け取れる', () => {
  const host = createPluginHost();
  const seen = [];
  host.hooks.on('registry:emote', ({ action, id }) => seen.push(`${action}:${id}`));
  host.use({
    id: 'emotes',
    setup(context) {
      context.register('emote', 'wave', { duration: 1 });
      context.defineRegistry('pc-part');
      context.register('pc-part', 'gpu', { slot: 'pcie' });
    }
  });
  assert.equal(host.registries.of('emote').get('wave').duration, 1);
  assert.equal(host.registries.of('pc-part').has('gpu'), true);
  assert.throws(() => host.registries.register('emote', 'wave', {}));
  assert.throws(() => host.registries.of('none'));
  assert.deepEqual(seen, ['add:wave']);
});

test('unload で、そのプラグインが登録したものを取り消す。依存されていれば外せない', () => {
  const host = createPluginHost();
  const calls = [];
  host.use({
    id: 'base',
    setup(context) {
      context.register('command', 'hello', () => 'hi');
      context.hooks.on('frame', () => calls.push('frame'));
      context.onDispose(() => calls.push('dispose'));
      return { greet: () => 'hi' };
    }
  });
  host.use({ id: 'child', requires: ['base'], setup: (context) => ({ text: context.plugin('base').greet() }) });
  assert.throws(() => host.use({ id: 'x', requires: ['none'], setup() {} }));
  assert.equal(host.plugins.get('child').text, 'hi');
  assert.throws(() => host.unload('base'));
  host.unload('child');
  host.unload('base');
  host.hooks.emit('frame');
  assert.deepEqual(calls, ['dispose']);
  assert.equal(host.registries.of('command').has('hello'), false);
});

test('非同期の setup は ready で待てる', async () => {
  const host = createPluginHost();
  host.use({ id: 'late', setup: async () => ({ value: 2 }) });
  await host.ready();
  assert.equal(host.plugins.get('late').value, 2);
});

test('任意の依存は、読み込まれていなければ undefined になる', () => {
  const host = createPluginHost();
  host.use({ id: 'a', setup: (context) => ({ other: context.plugin('none', { optional: true }) }) });
  assert.equal(host.plugins.get('a').other, undefined);
});

test('loadPlugins は依存の順に読み込み、enabled: false のプラグインを除く', () => {
  const host = createPluginHost();
  const order = [];
  const plugin = (id, deps = {}) => ({
    default: (options) => ({ id, ...deps, setup: () => (order.push(id), { options }) }),
    lang: { ja_jp: { [id]: id } }
  });
  const langs = [];
  const ids = loadPlugins(
    host,
    {
      './plugins/carry/index.js': plugin('carry', { requires: ['base'], optional: ['net'] }),
      './plugins/net/index.js': plugin('net'),
      './plugins/base/index.js': plugin('base'),
      './plugins/off/index.js': plugin('off')
    },
    { config: { base: { size: 2 }, off: { enabled: false } }, addLang: (table) => langs.push(table) }
  );
  assert.deepEqual(order, ['base', 'net', 'carry']);
  assert.deepEqual(ids, order);
  assert.equal(host.plugins.get('base').options.size, 2);
  assert.equal(langs.length, 3);
});

test('loadPlugins は依存の循環を知らせる', () => {
  const host = createPluginHost();
  const plugin = (id, other) => ({ default: () => ({ id, requires: [other], setup() {} }) });
  assert.throws(
    () => loadPlugins(host, { './plugins/a/index.js': plugin('a', 'b'), './plugins/b/index.js': plugin('b', 'a') }),
    /循環/
  );
});

test('loadPlugins は配列を渡すと、その順のまま読み込む', () => {
  const host = createPluginHost();
  const order = [];
  const module = (id) => ({ default: () => ({ id, setup: () => order.push(id) }) });
  loadPlugins(host, [
    { name: 'b', module: module('b') },
    { name: 'a', module: module('a') },
    { name: 'off', module: module('off') }
  ], { config: { off: { enabled: false } } });
  assert.deepEqual(order, ['b', 'a']);
});

test('setup に失敗したプラグインの登録は残さず、登録し直せる', () => {
  const host = createPluginHost();
  const broken = {
    id: 'a',
    setup(context) {
      context.register('command', 'run', () => {});
      throw new Error('setup failed');
    }
  };
  assert.throws(() => host.use(broken), /setup failed/);
  assert.equal(host.registries.of('command').has('run'), false);
  assert.equal(host.plugins.has('a'), false);
  host.use({ id: 'a', setup: (context) => void context.register('command', 'run', () => {}) });
  assert.equal(host.registries.of('command').has('run'), true);
});

test('非同期の setup の途中で外すと、その後の登録も取り消す', async () => {
  const host = createPluginHost();
  let resume;
  const waiting = new Promise((resolve) => {
    resume = resolve;
  });
  host.use({
    id: 'a',
    async setup(context) {
      await waiting;
      context.register('command', 'late', () => {});
    }
  });
  host.unload('a');
  resume();
  await host.ready();
  assert.equal(host.plugins.has('a'), false);
  assert.equal(host.registries.of('command').has('late'), false);
});

test('非同期の setup の失敗は ready で知らせ、登録を残さない', async () => {
  const host = createPluginHost();
  host.use({
    id: 'a',
    async setup(context) {
      context.register('command', 'run', () => {});
      throw new Error('setup failed');
    }
  });
  await assert.rejects(host.ready(), /setup failed/);
  assert.equal(host.plugins.has('a'), false);
  assert.equal(host.registries.of('command').has('run'), false);
});

test('取り消しの処理が失敗しても、残りを取り消す', () => {
  const host = createPluginHost();
  host.use({
    id: 'a',
    setup(context) {
      context.register('command', 'run', () => {});
      context.onDispose(() => {
        throw new Error('dispose failed');
      });
    }
  });
  assert.throws(
    () => host.unload('a'),
    (error) =>
      error instanceof AggregateError &&
      error.errors.some((cause) => cause instanceof Error && cause.message === 'dispose failed')
  );
  assert.equal(host.registries.of('command').has('run'), false);
  assert.equal(host.plugins.has('a'), false);
});

test('context.use で登録したプラグインは、親を外すか親の setup が失敗したときに一緒に外す', () => {
  const host = createPluginHost();
  const parent = (id, after = () => {}) => ({
    id,
    setup(context) {
      context.use({ id: `${id}-inner`, setup: (inner) => void inner.register('command', `${id}-open`, () => {}) });
      after();
    }
  });
  host.use(parent('a'));
  assert.ok(host.plugins.has('a-inner'));
  host.unload('a');
  assert.ok(!host.plugins.has('a-inner') && !host.registries.of('command').has('a-open'));
  assert.throws(() =>
    host.use(
      parent('b', () => {
        throw new Error('setup failed');
      })
    )
  );
  assert.ok(!host.plugins.has('b-inner') && !host.registries.of('command').has('b-open'));
});

test('scheduled render callbacks are released when their plugin unloads', () => {
  let active = true;
  let capturedReason = null;
  const cancel = () => {
    if (!active) return false;
    active = false;
    return true;
  };
  Object.defineProperty(cancel, 'active', { get: () => active });
  const host = createPluginHost({
    scheduleAt(time, reason) {
      assert.equal(time, 1234);
      capturedReason = reason;
      return cancel;
    }
  });
  host.use({
    id: 'delayed-ui',
    setup(context) {
      context.scheduleAt(1234, 'delayed-ui-update');
    }
  });
  assert.equal(capturedReason, 'delayed-ui-update');
  assert.equal(active, true);
  host.unload('delayed-ui');
  assert.equal(active, false);
});

test('hooks.wrap: before/after/replace, priority, dispose restores original', () => {
  const hooks = createHooks();
  const obj = { base: 10, add(x) { return this.base + x; } };
  const original = obj.add;
  const order = [];
  const offAfter = hooks.wrap(obj, 'add', {
    before(x) { order.push('before2'); return [x + 1]; },
    after(result) { order.push('after2'); return result * 2; }
  }, { priority: 2 });
  const offReplace = hooks.wrap(obj, 'add', (next, x) => { order.push('replace1'); return next(x) + 100; }, { priority: 1 });
  assert.equal(obj.add(1), (10 + 2) * 2 + 100);
  assert.deepEqual(order, ['replace1', 'before2', 'after2']);
  offReplace();
  assert.equal(obj.add(1), (10 + 2) * 2);
  offAfter();
  assert.equal(obj.add, original);
  assert.equal(obj.add(1), 11);
});

test('hooks.wrap: conflict detection and validation with reasons', () => {
  const hooks = createHooks();
  const obj = { f() { return 1; } };
  const off = hooks.wrap(obj, 'f', { after: (r) => r + 1 });
  obj.f = () => 99; // external replacement
  assert.throws(() => hooks.wrap(obj, 'f', { after: (r) => r }), /競合/);
  assert.equal(off(), false);
  assert.equal(obj.f(), 99);
  assert.throws(() => hooks.wrap(obj, 'missing', { after: (r) => r }), /関数ではありません/);
  assert.throws(() => hooks.wrap(obj, 'f', {}), /before \/ after \/ replace/);
  const frozen = Object.freeze({ g() { return 1; } });
  assert.throws(() => hooks.wrap(frozen, 'g', { after: (r) => r }), /差し替えできません/);
});

test('hooks.wrap via plugin context is restored on unload', () => {
  const host = createPluginHost();
  const obj = { f() { return 1; } };
  const original = obj.f;
  host.use({ id: 'wrapper', setup(context) { context.hooks.wrap(obj, 'f', { after: (r) => r + 1 }); } });
  assert.equal(obj.f(), 2);
  host.unload('wrapper');
  assert.equal(obj.f, original);
});

test('no plugin uses the removed flat context entries (including destructuring)', async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const flat = 'on|emit|app|dialog|showToast|modal|frame|scene|camera|renderer|controls|rendering|host|performance|setDebugActive';
  const stale = [];
  for (const root of ['src', 'sample']) {
    for (const entry of await readdir(root, { recursive: true })) {
      if (!/\.(js|md)$/.test(entry)) continue;
      const text = await readFile(`${root}/${entry}`, 'utf8');
      if (new RegExp(`context\\.(${flat})\\b`).test(text)) stale.push(`${root}/${entry} (context.<name>)`);
      // setup({ dialog }) / const { scene } = context のような分割代入の取り残しも拾う。
      // ui: { dialog } のような担当API経由（入れ子）だけを除いて、直下の名前を見る。
      // 入れ子があるからと丸ごと飛ばすと、{ renderer, ui: { dialog } } を見逃す。
      const topLevel = (body) => body.replace(/\w+:\s*\{[^{}]*\}/g, '');
      for (const match of text.matchAll(/(?:setup\(|= context(?![\w.])[^;]*?)\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
        if (new RegExp(`\\b(${flat})\\b`).test(topLevel(match[1])))
          stale.push(`${root}/${entry} (destructured: ${match[1].trim()})`);
      }
      for (const match of text.matchAll(/const \{((?:[^{}]|\{[^{}]*\})*)\} = context(?![\w.])/g)) {
        if (new RegExp(`\\b(${flat})\\b`).test(topLevel(match[1])))
          stale.push(`${root}/${entry} (destructured: ${match[1].trim()})`);
      }
    }
  }
  assert.deepEqual(stale, []);
});

test('context exposes late-provided player and diagnostics report readiness', async () => {
  const services = {};
  const host = createPluginHost(services);
  let received;
  let release;
  host.use({ id: 'early', setup(context) { received = context; } });
  host.use({ id: 'slow', setup: () => new Promise((resolve) => { release = () => resolve({ ok: true }); }) });
  assert.equal(received.player, undefined);
  services.player = { name: 'p' };
  assert.equal(received.player.name, 'p', 'player provided after setup is visible');
  assert.equal(host.diagnostics().find((row) => row.id === 'slow').ready, false);
  release();
  await host.ready();
  assert.equal(host.diagnostics().find((row) => row.id === 'slow').ready, true);
});

test('every hook name used in src/sample is registered in hook-names', async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const { isKnownHook } = await import('../src/hook-names.js');
  const unknown = new Set();
  for (const root of ['src', 'sample']) {
    for (const entry of await readdir(root, { recursive: true })) {
      if (!/\.js$/.test(entry)) continue;
      const text = await readFile(`${root}/${entry}`, 'utf8');
      for (const match of text.matchAll(/hooks\??\.(?:on|emit|filter|guard|check|applyFilters)\('([a-z][a-z0-9:_-]*)'/g)) {
        if (!isKnownHook(match[1])) unknown.add(`${match[1]} (${root}/${entry})`);
      }
    }
  }
  assert.deepEqual([...unknown], []);
  assert.equal(isKnownHook('registry:keybind'), true);
  assert.equal(isKnownHook('registry:'), false);
  assert.equal(isKnownHook('screen:show-url'), true);
});
