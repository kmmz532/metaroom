import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRun, heartsOf, inventoryOf, isEliminated, validSnapshot, CLOSET_PRESSURE, closetCode } from '../plugins/night-hotel/game.js';
import { PRICES, canCarry, drawerCoins, isSold, markSold, shopGoods, validInventory } from '../plugins/night-hotel/shop.js';
import { refusal } from '../plugins/night-hotel/shop-view.js';
import { planRoom, shopStock, isShopRoom, isChaseRoom, CHECKPOINTS } from '../rooms/night-hotel/room-plan.js';

const seeds = Array.from({ length: 400 }, (_, i) => i);
const at = (run, room, rest = {}) => Object.assign(run.state, { room, phase: 'safe', time: 0, history: '0'.repeat(room - 1), ...rest });
const goods = (seed, room, kind) => shopGoods(seed, room, true).find((item) => item.kind === kind);

test('every checkpoint lounge except the chase has a shop that always sells batteries', () => {
  assert.deepEqual(CHECKPOINTS.filter(isShopRoom), CHECKPOINTS.filter((room) => !isChaseRoom(room)));
  for (const seed of seeds) {
    assert.ok(shopStock(seed, 11).includes('battery'));
    assert.deepEqual(shopStock(seed, 30), []);
    assert.equal(shopGoods(seed, 11, false).some(({ kind }) => kind === 'bandage'), false);
    assert.equal(shopGoods(seed, 11, true).some(({ kind }) => kind === 'bandage'), true);
  }
});

test('a drawer gives its coins once, and the purse is shared', () => {
  const seed = seeds.find((value) => drawerCoins(value, 1, 0));
  const run = createRun(seed, 'host');
  run.join('guest');
  assert.deepEqual(run.act('guest', 'drawer', 0), { coins: drawerCoins(seed, 1, 0) });
  assert.equal(run.act('guest', 'drawer-close', 0), true);
  assert.equal(run.act('host', 'drawer', 0), true);
  assert.equal(run.state.coins, drawerCoins(seed, 1, 0));
  assert.ok(validSnapshot(run.snapshot()));
});

test('searching affords something at the first shop without buying everything', () => {
  const total = (seed) => Array.from({ length: 10 }, (_, i) => [0, 1, 2].reduce((sum, drawer) => sum + drawerCoins(seed, i + 1, drawer), 0)).reduce((a, b) => a + b);
  const mean = seeds.reduce((sum, seed) => sum + total(seed), 0) / seeds.length;
  assert.ok(mean > PRICES.lockpick * 2 && mean < PRICES.salt + PRICES.watch, String(mean));
});

test('a purchase needs coins, room in the bag and stock', () => {
  const seed = seeds.find((value) => goods(value, 11, 'watch'));
  const run = createRun(seed, 'host', 11);
  const watch = goods(seed, 11, 'watch');
  run.state.coins = watch.price - 1;
  assert.equal(run.act('host', 'buy', watch.index), false);
  assert.equal(refusal(run.snapshot(), 'host', 11, watch), 'hotel.shop.short');
  run.state.coins = watch.price * 3;
  assert.deepEqual(run.act('host', 'buy', watch.index), { bought: 'watch' });
  assert.equal(run.state.coins, watch.price * 2);
  assert.equal(inventoryOf(run.state, 'host'), 'FW');
  assert.equal(run.act('host', 'buy', watch.index), false);
  assert.equal(refusal(run.snapshot(), 'host', 11, watch), 'hotel.shop.sold');
  const battery = goods(seed, 11, 'battery');
  assert.deepEqual(run.act('host', 'buy', battery.index), { bought: 'battery' });
  assert.deepEqual(run.act('host', 'buy', battery.index), { bought: 'battery' });
  for (const [index, room] of [[99, 11], [-1, 11], [undefined, 11], [battery.index, 10], [battery.index, 12]]) assert.equal(run.act('host', 'buy', index, room), false);
  assert.ok(validSnapshot(run.snapshot()));
  assert.equal(validSnapshot({ ...run.snapshot(), coins: -1 }), false);
  assert.equal(validSnapshot({ ...run.snapshot(), sold: 2 ** 20 }), false);
});

test('sold marks are separate per shop and slot', () => {
  let sold = 0;
  for (const room of [11, 41]) sold = markSold(sold, room, 3);
  assert.deepEqual([[11, 3], [21, 3], [41, 3], [41, 2]].map(([room, index]) => isSold(sold, room, index)), [true, false, true, false]);
  assert.equal(markSold(sold, 11, 3), sold);
});

test('a bag holds one lighter and one watch, but several picks and phials', () => {
  assert.ok(validInventory('FPPSS') && validInventory('FLWSP'));
  for (const bag of ['FWW', 'FLL', 'FPPPPP', 'FX', 'W']) assert.equal(validInventory(bag), false);
  assert.deepEqual([canCarry('FW', 'watch'), canCarry('FS', 'salt'), canCarry('FPPPP', 'salt'), canCarry('F', 'battery')], [false, true, false, false]);
});

test('salt turns away one whole pass, and only one', () => {
  const run = createRun(42, 'host');
  const hit = { exposed: () => [{ id: 'host' }] };
  at(run, 4, { phase: 'passing', time: 3.6 });
  run.state.party[0][2] = 'FS';
  for (let i = 0; i < 4; i++) run.tick(0.5, hit);
  assert.equal(run.state.phase, 'passing');
  assert.equal(inventoryOf(run.state, 'host'), 'F');
  Object.assign(run.state, { phase: 'warning', time: 0.1 });
  run.tick(0.5, hit);
  assert.equal(run.state.phase, 'failed');
  assert.equal(run.state.failure[1], 'rush');
});

test('salt does not stop the chaser', () => {
  const run = createRun(42, 'host', 30);
  run.state.phase = 'chase';
  run.state.party[0][2] = 'FS';
  run.tick(0.1, { chaseCaught: () => [{ id: 'host' }] });
  assert.equal(run.state.phase, 'failed');
});

test('a direct hit eliminates at once whatever hearts remain', () => {
  const run = createRun(42, 'host', 1, 0, 'hard');
  at(run, 4, { phase: 'passing', time: 3.6 });
  assert.equal(heartsOf(run.state, 'host'), 3);
  run.tick(0.5, { exposed: () => [{ id: 'host' }] });
  assert.equal(run.state.phase, 'failed');
});

test('three small mistakes end a Hard run, and bandages and the checkpoint heal', () => {
  const run = createRun(42, 'host', 1, 0, 'hard', () => .9);
  assert.equal(run.hurt('host'), true);
  assert.equal(run.hurt('host'), true);
  assert.equal(heartsOf(run.state, 'host'), 1);
  assert.ok(validSnapshot(run.snapshot()));
  at(run, 11, { coins: 1000 });
  const bandage = goods(42, 11, 'bandage');
  assert.deepEqual(run.act('host', 'buy', bandage.index), { bought: 'bandage' });
  assert.deepEqual(run.act('host', 'buy', bandage.index), { bought: 'bandage' });
  assert.equal(run.act('host', 'buy', bandage.index), false);
  assert.equal(run.state.party[0].length, 3);
  run.hurt('host');
  at(run, 24, { phase: 'opening', time: 0.1 });
  run.tick(0.2);
  assert.equal(run.state.room, 25);
  assert.equal(heartsOf(run.state, 'host'), 3);
  for (let i = 0; i < 2; i++) run.hurt('host');
  assert.equal(run.hurt('host'), 'eliminated');
  assert.equal(isEliminated(run.state, 'host'), true);
  assert.deepEqual(run.state.failure, [25, 'wound']);
  assert.ok(validSnapshot(run.snapshot()));
});

test('hearts do not exist in Classic', () => {
  const run = createRun(42, 'host');
  assert.equal(run.hurt('host'), false);
  assert.equal(validSnapshot({ ...run.snapshot(), party: [['host', false, 'F', 1]] }), false);
});

test('a wardrobe occupied too long costs a heart in Hard only', () => {
  for (const [difficulty, length] of [['hard', 4], ['classic', 3]]) {
    const run = createRun(42, 'host', 1, 0, difficulty);
    at(run, 5);
    run.state.party[0][1] = closetCode(5, 0);
    assert.deepEqual(run.updateClosetPressure(CLOSET_PRESSURE.eject), [{ id: 'host', forced: true }]);
    assert.equal(run.state.party[0].length, length);
  }
});

test('the new items appear in rooms without crowding out the old ones', () => {
  const found = {};
  for (const seed of seeds.slice(0, 100)) for (let room = 1; room <= 50; room++) {
    const { loot } = planRoom(seed, room);
    if (loot) found[loot] = (found[loot] ?? 0) + 1;
  }
  assert.ok(found.watch > 100 && found.salt > 30);
  assert.ok(found.lighter > found.watch && found.lockpick > found.salt * 5);
});
