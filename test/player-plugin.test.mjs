import assert from 'node:assert/strict';
import test from 'node:test';
import { createPluginHost } from '../src/plugins.js';
import { createPlayerPlugin } from '../src/plugins/player/plugin.js';
const player = createPlayerPlugin(() => { throw new Error('must not create'); });

test('player plugin provides context.player and disposes on unload', () => {
  const services = {};
  const host = createPluginHost(services);
  let disposed = 0;
  const fake = { dispose: () => { disposed++; services.player = undefined; } };
  const app = { host, provide: (name, value) => { services[name] = value ?? undefined; } };
  const make = createPlayerPlugin((givenApp, options) => {
    assert.equal(givenApp, app);
    assert.deepEqual(options, { autoUpdate: true });
    app.provide('player', fake);
    return fake;
  });
  host.use(make(app, { autoUpdate: true }));
  assert.equal(host.plugins.get('player'), fake);
  let seen;
  host.use({ id: 'consumer', setup(context) { seen = context.player; } });
  assert.equal(seen, fake);
  host.unload('consumer');
  host.unload('player');
  assert.equal(disposed, 1);
  assert.equal(services.player, undefined);
});

test('player plugin rejects missing app and double provision with reasons', () => {
  const host = createPluginHost({});
  assert.throws(() => host.use(player()), /createMetaroom の app が必要/);
  const services = { player: {} };
  const host2 = createPluginHost(services);
  const app = { host: host2, provide() {} };
  assert.throws(() => host2.use(player(app)), /すでに提供されています/);
});
