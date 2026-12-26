import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom } from '../../test/support/entity-room.mjs';
import { closetCode, createRun, openedDrawers } from '../../extrapack/src/plugins/night-hotel/game.js';
import { SHARED_RUN, SharedHotelRun } from '../../extrapack/src/plugins/night-hotel/shared-run.js';
import { planRoom } from '../../extrapack/src/rooms/night-hotel/room-plan.js';

function hotel(options) {
  const room = createRoom((place, one) => {
    const screen = { run: null, shown: [], full: false };
    const host = () => !one.service || ['host', 'local'].includes(one.service.selfId);
    screen.shared = new SharedHotelRun({
      run: () => screen.run, authority: host, self: () => one.service.selfId,
      admit: id => !screen.full && screen.run.join(id), remove: id => screen.run.remove(id),
      judge: (run, id, data) => {
        const outcome = run.act(id, data.kind, data.index, data.room);
        return outcome ? { results: typeof outcome === 'object' ? [{ kind: 'find', ...outcome }] : [] } : null;
      }
    });
    place(SHARED_RUN, screen.shared, { prompts: false, onChange: () => { screen.shown.push(...screen.shared.newResults()); } });
    one.game = screen;
  }, options);
  let n = 0;
  const perform = (one, action, value) => one.service.perform(SHARED_RUN, action, value ? { ...value, n: ++n } : ++n);
  const act = (one, kind, index) => {
    const { seed, attempt, room: number } = one.game.shared.progress();
    return perform(one, 'act', { kind, index, room: number, seed, attempt });
  };
  return { ...room, perform, act };
}
const start = room => {
  const { game } = room.host;
  game.run = createRun(9, 'host', 1, 0, 'hard', game.shared.random);
};

test('a visitor joins, is refused when there is no place, and leaves', () => {
  const room = hotel({ guests: ['a', 'b'] });
  start(room);
  room.perform(room.screens.a, 'join');
  room.run(30);
  assert.deepEqual(room.screens.b.game.shared.progress().party.map(([id]) => id), ['host', 'a']);
  room.host.game.full = true;
  room.perform(room.screens.b, 'join');
  room.run(30);
  assert.deepEqual(room.screens.b.game.shown.map(({ kind, by }) => [kind, by]), [['join-refused', 'b']]);
  room.perform(room.screens.a, 'leave');
  room.run(30);
  assert.deepEqual(room.host.game.run.state.party.map(([id]) => id), ['host']);
});

test('a guest sees a drawer open at once, and learns its contents from the host', () => {
  const room = hotel({ guests: ['a'], delay: 6 });
  start(room);
  room.perform(room.screens.a, 'join');
  room.run(60);
  const { a } = room.screens;
  const plan = planRoom(9, 1, 'hard');
  const drawer = [0, 1, 2].find(index => index !== plan.keyDrawer && index !== plan.lootDrawer);
  const coins = room.host.game.run.state.coins;
  room.act(a, 'drawer', drawer);
  room.run(1);
  assert.equal(openedDrawers(a.game.shared.progress(), 1), 1 << drawer);
  assert.equal(a.game.shared.progress().coins, coins);
  room.run(60);
  const found = room.host.game.run.state.coins - coins;
  assert.equal(a.game.shared.progress().coins, coins + found);
  assert.equal(a.game.shown.filter(({ kind }) => kind === 'find').reduce((sum, find) => sum + find.coins, 0), found);
});

test('two members cannot hide in the same closet', () => {
  const room = hotel({ guests: ['a', 'b'], delay: 6 });
  let seed = 0;
  while (!planRoom(seed, 1, 'hard').closets) seed++;
  const { game } = room.host;
  game.run = createRun(seed, 'host', 1, 0, 'hard', game.shared.random);
  for (const id of ['a', 'b']) room.perform(room.screens[id], 'join');
  room.run(60);
  for (const id of ['a', 'b']) room.act(room.screens[id], 'hide', 0);
  room.run(80);
  const hidden = one => one.game.shared.progress().party.filter(([, place]) => place === closetCode(1, 0)).map(([id]) => id);
  assert.equal(hidden(room.host).length, 1);
  assert.deepEqual(hidden(room.screens.a), hidden(room.host));
  assert.deepEqual(hidden(room.screens.b), hidden(room.host));
});

test('notices of the host reach everyone once, and the end of the game clears the progress', () => {
  const room = hotel({ guests: ['a'] });
  start(room);
  room.run(20);
  room.host.game.shared.announce('host', { kind: 'closet', to: 'a', forced: true });
  room.host.game.shared.announce('host', { kind: 'closet', to: 'host', forced: false });
  room.run(40);
  for (const one of [room.host, room.screens.a]) assert.deepEqual(one.game.shown.map(({ to }) => to), ['a', 'host']);
  room.host.game.run = null;
  room.run(20);
  assert.equal(room.screens.a.game.shared.progress(), null);
});
