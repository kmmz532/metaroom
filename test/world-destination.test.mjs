import assert from 'node:assert/strict';
import test from 'node:test';
import { createDestinationRegistry, createTransition } from '../src/world/destination.js';

const lobby = { worldId: 'w', roomId: 'lobby', spawnId: 'entrance' };
const annex = { worldId: 'w', roomId: 'annex', spawnId: 'door' };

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
  assert.equal((await transition.request({ worldId: 'w', roomId: 'x', spawnId: 'y' })).code,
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

test('cancel ends a stalled preparation at once, and its late end changes nothing', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const applied = [];
  const transition = setup(({ destination }) => applied.push(destination.roomId));
  const stalled = transition.request(annex, { prepare: () => gate });
  await Promise.resolve();
  assert.equal(transition.cancel(), true);
  assert.equal((await stalled).code, 'transition-cancelled');
  assert.equal(transition.inProgress(), false);
  assert.equal(transition.cancel(), false);
  assert.equal((await transition.request(lobby)).ok, true);
  release();
  await new Promise(resolve => setTimeout(resolve));
  assert.deepEqual(applied, ['lobby']);
  assert.deepEqual(transition.current(), lobby);
});

test('an arrival that throws is refused by the synchronous resolver too', t => {
  t.mock.method(console, 'error', () => {});
  const registry = createDestinationRegistry();
  registry.register(annex, () => { throw new Error('broken'); });
  assert.deepEqual(registry.resolveSync(annex), { ok: false, code: 'transition-failed' });
});

test('baseline menu navigation resolves through the destination registry', async () => {
  const { createBaselineNavigation } = await import('../experiments/v2-baseline/navigation.js');
  const applied = [];
  const navigation = createBaselineNavigation({
    worldId: 'v2-baseline',
    spawns: { lab: { x: 0, z: 4, yaw: 0 }, annex: { x: 18, z: 0, yaw: 3 } },
    currentRoom: 'lab',
    apply: resolved => applied.push(resolved)
  });
  assert.equal((await navigation.visit('annex')).ok, true);
  assert.deepEqual(applied[0].arrival, { position: [18, 0, 0], yaw: 3 });
  assert.equal(navigation.current().roomId, 'annex');
  assert.equal((await navigation.visit('nowhere')).code, 'unknown-destination');
  assert.equal(navigation.current().roomId, 'annex');
});
