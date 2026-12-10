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
