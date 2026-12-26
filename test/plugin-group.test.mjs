import assert from 'node:assert/strict';
import test from 'node:test';
import { createPluginHost } from '../src/plugins.js';
import { checkPluginGroup, createPluginGroupManager, resolvePluginGroup } from '../src/plugin-group.js';

const plugin = (id, requires = [], setup = () => ({ id })) => ({ id, requires, setup });
const group = (id, plugins) => ({ id, version: '1.0.0', plugins });

test('PluginGroup validates unique members and supported roles', () => {
  assert.deepEqual(checkPluginGroup(group('official.tools', [
    'base', { id: 'editor', role: 'optional' }, { id: 'themes', role: 'recommended' }
  ])), { ok: true, problems: [] });
  assert.deepEqual(checkPluginGroup(group('bad', ['base', 'base'])).problems, ['duplicate-plugin:base']);
  assert.deepEqual(checkPluginGroup(group('bad', [{ id: 'base', role: 'maybe' }])).problems, ['invalid-plugin-role:base']);
  assert.deepEqual(checkPluginGroup({ id: 'bad id', version: 'latest', plugins: [] }).problems,
    ['invalid-id', 'invalid-version']);
});

test('PluginGroup resolves required members, selected options and transitive dependencies', () => {
  const available = [
    plugin('shared'),
    plugin('editor', ['shared']),
    plugin('themes'),
    plugin('extras')
  ];
  const result = resolvePluginGroup(group('creator', [
    'editor', { id: 'themes', role: 'optional' }, { id: 'extras', role: 'recommended' }
  ]), available, { includeOptional: ['themes'] });
  assert.equal(result.ok, true);
  assert.deepEqual(result.pluginIds, ['shared', 'editor', 'themes']);
  assert.deepEqual(result.allPluginIds, ['shared', 'editor', 'themes']);
  assert.deepEqual(result.skipped, ['extras']);
});

test('PluginGroupのメンバーは、excludeまたは設定のenabled: falseで個別に外せる', async () => {
  const pack = group('pack', ['shared', 'editor', 'themes']);
  const available = [plugin('shared'), plugin('editor', ['shared']), plugin('themes')];
  const result = resolvePluginGroup(pack, available, { exclude: ['themes'] });
  assert.deepEqual([result.ok, result.pluginIds, result.skipped], [true, ['shared', 'editor'], ['themes']]);
  assert.deepEqual(resolvePluginGroup(pack, available, { config: { themes: { enabled: false }, editor: { enabled: true } } }).pluginIds, ['shared', 'editor']);
  // 外したものを必要とするプラグインが残る場合と、メンバーにないidは、理由を示して拒否する
  assert.deepEqual(resolvePluginGroup(pack, available, { exclude: ['shared'] }).problems, ['excluded-dependency:editor -> shared']);
  assert.deepEqual(resolvePluginGroup(pack, available, { exclude: ['theme'] }).problems, ['unknown-exclude:theme']);
  // アプリが先に登録したものは、そのまま使用できる
  assert.deepEqual(resolvePluginGroup(pack, available, { exclude: ['shared'], installedPluginIds: ['shared'] }).pluginIds, ['editor', 'themes']);

  const host = createPluginHost();
  const installed = await createPluginGroupManager(host).install(pack, available, { exclude: ['themes'] });
  assert.deepEqual([installed.skipped, host.plugins.has('themes')], [['themes'], false]);
});

test('PluginGroup reports missing dependencies and cycles before loading code', () => {
  const missing = resolvePluginGroup(group('broken', ['editor']), [plugin('editor', ['missing'])]);
  assert.deepEqual(missing.problems, ['missing-plugin:missing']);
  const cycle = resolvePluginGroup(group('cycle', ['a']), [plugin('a', ['b']), plugin('b', ['a'])]);
  assert.equal(cycle.ok, false);
  assert.match(cycle.problems[0], /dependency-cycle:a -> b -> a/);
});

test('PluginGroup managers share ownership state for the same host', () => {
  const host = createPluginHost();
  assert.equal(createPluginGroupManager(host), createPluginGroupManager(host));
});

test('PluginGroup installs and unloads shared dependencies by reference count', async () => {
  const host = createPluginHost();
  const manager = createPluginGroupManager(host);
  const provider = plugin('shared-provider');
  const consumer = plugin('editor', ['shared-provider']);
  const providerGroup = group('provider-group', ['shared-provider']);
  const editorGroup = group('editor-group', ['editor']);

  await manager.install(providerGroup, [provider]);
  await manager.install(editorGroup, [provider, consumer]);
  assert.deepEqual([...host.plugins.keys()], ['shared-provider', 'editor']);
  assert.equal(manager.list().length, 2);

  const first = manager.uninstall('provider-group');
  assert.deepEqual(first.unloaded, []);
  assert.equal(host.plugins.has('shared-provider'), true, 'the second group still references the provider');

  const second = manager.uninstall('editor-group');
  assert.deepEqual(second.unloaded, ['editor', 'shared-provider']);
  assert.equal(host.plugins.size, 0);
  assert.equal(manager.uninstall('editor-group'), false);
});

test('PluginGroup does not take ownership of plugins installed outside the manager', async () => {
  const host = createPluginHost();
  host.use(plugin('external'));
  const manager = createPluginGroupManager(host);
  await manager.install(group('addon', ['addon']), [plugin('addon', ['external'])]);
  manager.uninstall('addon');
  assert.equal(host.plugins.has('external'), true);
  assert.equal(host.plugins.has('addon'), false);
});

test('PluginGroup rolls back newly loaded plugins when setup fails', async () => {
  const host = createPluginHost();
  const manager = createPluginGroupManager(host);
  const stable = plugin('stable');
  const broken = plugin('broken', ['stable'], () => { throw new Error('setup failed'); });
  await assert.rejects(manager.install(group('bad-group', ['broken']), [stable, broken]), /setup failed/);
  assert.equal(host.plugins.size, 0);
  assert.equal(manager.has('bad-group'), false);
});

test('PluginGroup keeps a dependency alive when a non-group plugin starts using it', async () => {
  const host = createPluginHost();
  const manager = createPluginGroupManager(host);
  await manager.install(group('provider', ['shared']), [plugin('shared')]);
  host.use(plugin('external-consumer', ['shared']));
  const result = manager.uninstall('provider');
  assert.deepEqual(result.retained, ['shared']);
  assert.equal(host.plugins.has('shared'), true);
  assert.equal(host.plugins.has('external-consumer'), true);
});

test('PluginGroup rejects unknown declaration keys and duplicate available plugins with reasons', () => {
  assert.deepEqual(
    checkPluginGroup({ id: 'pack', version: '1.0.0', name: 'x', plugins: [{ id: 'a', extra: 1 }] }).problems,
    ['unknown-key:name', 'unknown-member-key:extra']
  );
  assert.deepEqual(
    resolvePluginGroup(group('pack', ['a']), [plugin('a'), plugin('a')]).problems,
    ['duplicate-available-plugin:a']
  );
});

test('PluginGroup rejects a concurrent install of the same group', async () => {
  const host = createPluginHost();
  const manager = createPluginGroupManager(host);
  const slow = plugin('slow', [], async () => {
    await new Promise(resolve => setTimeout(resolve, 10));
    return {};
  });
  const first = manager.install(group('g', ['slow']), [slow]);
  await assert.rejects(manager.install(group('g', ['slow']), [slow]), /already-installed/);
  await first;
  assert.equal(manager.has('g'), true);
});

test('PluginGroup serializes concurrent installations that could share dependencies', async () => {
  const host = createPluginHost();
  const manager = createPluginGroupManager(host);
  const slow = plugin('shared', [], async () => {
    await new Promise(resolve => setTimeout(resolve, 10));
    return {};
  });
  const first = manager.install(group('first', ['shared']), [slow]);
  await assert.rejects(
    manager.install(group('second', ['shared']), [slow]),
    /plugin-group-install-in-progress/
  );
  await first;
  assert.equal(manager.has('first'), true);
  assert.equal(manager.has('second'), false);
  assert.equal(host.plugins.has('shared'), true);
});
