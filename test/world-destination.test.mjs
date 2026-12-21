import assert from 'node:assert/strict';
import test from 'node:test';
import { createDestinationRegistry, createTransition } from '../src/world/destination.js';

const lobby = { worldId: 'w', areaId: 'lobby', spawnId: 'entrance' };
const annex = { worldId: 'w', areaId: 'annex', spawnId: 'door' };

function setup(apply = () => {}) {
  const registry = createDestinationRegistry();
  registry.register(lobby, () => ({ position: [0, 0, 0], yaw: 0 }));
  registry.register(annex, () => ({ position: [18, 0, 0], yaw: Math.PI }));
  return createTransition({ registry, current: lobby, apply });
}

test('portal and menu requests resolve to the same arrival', async () => {
  const applied = [];
  const transition = setup(({ arrival }) => applied.push(arrival));
  const viaPortal = await transition.request(annex);
  assert.equal(viaPortal.ok, true);
  assert.deepEqual(transition.current(), annex);
  await transition.request(lobby);
  const viaMenu = await transition.request(annex);
  assert.deepEqual(viaMenu.arrival, viaPortal.arrival);
  assert.equal(applied.length, 3);
});

test('unknown destination and failure keep the current location', async () => {
  const transition = setup(() => { throw new Error('load failed'); });
  assert.equal((await transition.request({ worldId: 'w', areaId: 'x', spawnId: 'y' })).code,
    'unknown-destination');
  const failed = await transition.request(annex);
  assert.equal(failed.code, 'transition-failed');
  assert.deepEqual(transition.current(), lobby);
});

test('duplicate requests and cancel cannot double-teleport', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const transition = setup();
  const first = transition.request(annex, { prepare: () => gate });
  assert.equal((await transition.request(lobby)).code, 'transition-in-progress');
  assert.equal(transition.cancel(), true);
  release();
  assert.equal((await first).code, 'transition-cancelled');
  assert.deepEqual(transition.current(), lobby);
  assert.equal((await transition.request(annex)).ok, true);
});
