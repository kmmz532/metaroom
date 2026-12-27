import test from 'node:test';
import assert from 'node:assert/strict';
import { createCodeLabRuntime } from '../plugins/code-lab/runtime.js';

const makeRuntime = (extra = {}) => {
  const logs = [];
  const player = {
    group: {
      position: {
        x: 0, y: 0, z: 0,
        set(x, y, z) { this.x = x; this.y = y; this.z = z; },
        toArray() { return [this.x, this.y, this.z]; }
      },
      rotation: { y: 0 }
    }
  };
  const added = [];
  const group = { add: object => added.push(object), remove() {} };
  const runtime = createCodeLabRuntime({
    group,
    player,
    hooks: { filter: () => () => {}, on: () => () => {} },
    ...extra
  });
  return { runtime, logs, player, added, onLog: entry => logs.push(entry.text) };
};

test('avatar.rotation() は turn と同じ符号の度で現在の向きを返す', async () => {
  const { runtime, logs, player, onLog } = makeRuntime();
  try {
    const error = await runtime.run(`
      console.log(avatar.rotation());
      await avatar.turn(90);
      const angle = avatar.rotation();
      console.log(angle);
      if (angle > 45) console.log('right');
      await avatar.turn(270);
      console.log(avatar.rotation());
    `, { onLog });
    assert.equal(error, null);
    assert.deepEqual(logs, ['0', '90', 'right', '0']);
    // 手動操作などで rotation.y が一周を超えていても -180〜180 に収まる
    player.group.rotation.y = -Math.PI * 3; // turn 換算で 540 度
    const error2 = await runtime.run('console.log(avatar.rotation());', { onLog });
    assert.equal(error2, null);
    assert.equal(logs.at(-1), '180');
  } finally {
    runtime.dispose();
  }
});

test('context / host / app / player / THREE / scene / document へ直接触れる', async () => {
  const pluginApi = { room: () => 'code-lab-room', touch: value => value };
  const context = {
    plugins: new Map([['portal', pluginApi]]),
    render: { scene: { name: 'scene' }, camera: { name: 'camera' }, renderer: { name: 'renderer' } },
    hooks: { name: 'hooks' }
  };
  const app = { name: 'app', host: context };
  const { runtime, logs, player, onLog } = makeRuntime({ context, app });
  try {
    const error = await runtime.run(`
      console.log(context === host);
      console.log(app.name);
      console.log(player === avatar.player);
      console.log(typeof THREE.Mesh);
      console.log(scene.name, camera.name, metaroom.renderer.name);
      console.log(metaroom.plugins.get('portal').room());
      console.log(metaroom.plugins.list().join(','));
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
      console.log(metaroom.plugins.get('portal').touch(mesh) === mesh);
      console.log(typeof document);
      avatar.teleport(10, 20, -30);
      console.log(avatar.position().join(','));
    `, { onLog });
    assert.equal(error, null);
    assert.deepEqual(logs, [
      'true', 'app', 'true', 'function', 'scene camera renderer',
      'code-lab-room', 'portal', 'true', 'undefined', '10,20,-30'
    ]);
    assert.equal(player.group.position.y, 20);
  } finally {
    runtime.dispose();
  }
});

test('個数・座標・大きさ・時間に上限がない', async () => {
  const { runtime, logs, added, onLog } = makeRuntime();
  try {
    const error = await runtime.run(`
      for (let i = 0; i < 150; i++) objects.box({ x: i * 10, y: 100 + i, z: -500 });
      const big = objects.sphere({ x: 9999, y: -9999, z: 9999, radius: 50 });
      big.scale(100);
      big.move({ x: 10000, y: 0, z: 0 });
      console.log(big.position().join(','));
      console.log(objects.list().length);
      await wait(0);
      console.log('waited');
    `, { onLog });
    assert.equal(error, null);
    assert.deepEqual(logs, ['19999,-9999,9999', '151', 'waited']);
    assert.equal(added.length, 151);
    assert.equal(runtime.objectCount, 151);
  } finally {
    runtime.dispose();
  }
});

test('UIのclear/removeが失敗した場合もコールバックを保持する', async () => {
  let onEvent;
  let callbackId;
  const { runtime, logs, onLog } = makeRuntime({
    uiHost: {
      createPanel(_id, _options, callback) { onEvent = callback; },
      addElement(_id, element) { callbackId = element.callbackId; },
      clearPanel() { throw new Error('clear failed'); },
      removePanel() { throw new Error('remove failed'); },
      hasPanels: () => true,
      dispose() {}
    }
  });
  try {
    const error = await runtime.run(`
      const panel = ui.panel();
      panel.button('Click', () => console.log('callback-kept'));
      try { panel.clear(); } catch {}
      try { panel.remove(); } catch {}
    `, { onLog });
    assert.equal(error, null);
    assert.ok(callbackId);
    onEvent(callbackId);
    assert.ok(logs.includes('callback-kept'));
  } finally {
    runtime.dispose();
  }
});

test('停止すると待機中の実行が終わり、物とパネルが片付く', async () => {
  let disposed = false;
  const { runtime, onLog } = makeRuntime({
    uiHost: {
      createPanel() {},
      addElement() {},
      hasPanels: () => true,
      dispose() { disposed = true; }
    }
  });
  try {
    const result = runtime.run('objects.box(); ui.panel(); await wait(3600);', { onLog });
    assert.equal(runtime.running, true);
    assert.equal(runtime.objectCount, 1);
    runtime.stop();
    const error = await result;
    assert.equal(error.message, 'Execution stopped');
    assert.equal(runtime.running, false);
    assert.equal(runtime.objectCount, 0);
    assert.equal(disposed, true);
  } finally {
    runtime.dispose();
  }
});
