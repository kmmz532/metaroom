import assert from 'node:assert/strict';
import test from 'node:test';
import { createBlockers, createPluginHost } from '../src/plugins.js';

test('プラグインの setup に context を渡し、戻り値を保持する', () => {
  const host = createPluginHost({ scene: 'scene' });
  let received;
  host.use({
    id: 'sample',
    setup(context) {
      received = context;
      return { value: 1 };
    }
  });
  assert.equal(received.scene, 'scene');
  assert.deepEqual(host.plugins.get('sample'), { value: 1 });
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
      const off = context.on('frame', (dt) => calls.push(dt));
      context.on('frame', () => off());
    }
  });
  host.events.emit('frame', 0.1);
  host.events.emit('frame', 0.2);
  assert.deepEqual(calls, [0.1]);
});

test('止める条件は、どれか1つでも真なら止める', () => {
  const blockers = createBlockers();
  let busy = false;
  blockers.add('movement', () => false);
  const remove = blockers.add('movement', () => busy);
  assert.equal(blockers.isBlocked('movement'), false);
  busy = true;
  assert.equal(blockers.isBlocked('movement'), true);
  assert.equal(blockers.isBlocked('dialog'), false);
  remove();
  assert.equal(blockers.isBlocked('movement'), false);
});

test('メニュー・当たり判定・共有状態を登録できる', () => {
  const host = createPluginHost();
  host.use({
    id: 'furniture',
    setup(context) {
      context.menu.add('tools', { label: '家具配置' });
      context.colliders.add(() => []);
      context.shared.define('furniture', { read: () => 1, apply() {} });
    }
  });
  assert.deepEqual(
    host.menu.list('tools').map((item) => item.label),
    ['家具配置']
  );
  assert.equal(host.colliders.list().length, 1);
  assert.deepEqual(host.shared.keys(), ['furniture']);
  assert.equal(host.shared.get('furniture').validate(), true);
  assert.throws(() => host.shared.get('x').read());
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
      context.on('frame', () => calls.push('frame'));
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
