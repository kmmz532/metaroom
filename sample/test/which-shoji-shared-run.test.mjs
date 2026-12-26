import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom } from '../../test/support/entity-room.mjs';
import { SHARED_RUN, SharedShojiRun } from '../../extrapack/src/plugins/which-shoji/shared-run.js';

// Everyone stands in the first room, next to every piece of furniture.
const at = { x: 0, y: 0, z: 0 };
function world(run) {
  const near = { x: .3, y: 0, z: 0 };
  return {
    roomAt: () => run()?.next ?? 0, colliders: () => [], coveredShelterAt: () => null, charms: [], lamps: [],
    get doors() { return [0, 1, 2].map(index => ({ room: run().next, index, target: near, open: false })); },
    get chests() { return [0, 1, 2].map(slot => ({ room: run().next, slot, kind: 'surface', target: near })); }
  };
}
function party(options) {
  const screens = {};
  const room = createRoom((place, one) => {
    const screen = { run: null, shown: [] };
    const host = () => !one.service || ['host', 'local'].includes(one.service.selfId);
    screen.shared = new SharedShojiRun({
      run: () => screen.run, world: world(() => screen.run), authority: host, self: () => one.service.selfId, together: () => true,
      seat: id => host() && id === one.service.selfId ? 'local' : id
    });
    place(SHARED_RUN, screen.shared, { prompts: false, onChange() {
      if (!host()) screen.run = screen.shared.restore(screen.run);
      screen.shown.push(...screen.shared.newResults());
    } });
    one.game = screen;
    screens[Object.keys(screens).length] = screen;
  }, options);
  let n = 0;
  room.act = (one, kind, index = 0) => one.service.perform(SHARED_RUN, 'act',
    { kind, room: one.game.run.next, index, seed: one.game.run.seed, start: one.game.run.start, n: ++n });
  return room;
}
const plain = run => { const { elapsed, cooldown, ...rest } = run.snapshot(); return rest; };

test('a guest and a late guest receive the whole run of the host', () => {
  const room = party();
  room.host.game.run = room.host.game.shared.create(7, 0, 'hard');
  room.run(20);
  assert.deepEqual(plain(room.screens.a.game.run), plain(room.host.game.run));
  const late = room.join('late');
  room.run(40);
  assert.deepEqual(plain(late.game.run), plain(room.host.game.run));
});

test('a guest sees its own door at once, and everyone is told the result once', async () => {
  const room = party({ guests: ['a', 'b'], delay: 6 });
  room.host.game.run = room.host.game.shared.create(7, 0, 'classic');
  room.run(40);
  const { a, b } = room.screens;
  const pending = room.act(a, 'door', 1);
  room.run(1);
  assert.equal((await pending).ok, true);
  assert.equal(a.game.run.next, 1);
  assert.equal(room.host.game.run.next, 0);
  room.run(60);
  for (const one of [room.host, a, b]) {
    assert.equal(one.game.run.next, 1);
    assert.equal(one.game.run.firstDoor, 1);
    assert.deepEqual(one.game.shown.map(({ by, kind, detail }) => [by, kind, detail]), [['a', 'door', 'correct']]);
  }
});

test('when two people open a door together, the host accepts one', async () => {
  const room = party({ guests: ['a', 'b'], delay: 6 });
  room.host.game.run = room.host.game.shared.create(7, 0, 'classic');
  room.run(40);
  const { a, b } = room.screens;
  room.act(a, 'door', 0); room.act(b, 'door', 2);
  room.run(80);
  const chosen = room.host.game.run.firstDoor;
  for (const one of [a, b]) assert.equal(one.game.run.firstDoor, chosen);
  assert.equal(room.host.game.shown.length, 1);
});

test('the clocks of a guest follow the host between publications', () => {
  const room = party({ delay: 2 });
  const run = room.host.game.run = room.host.game.shared.create(7, 0, 'classic');
  for (let i = 0; i < 90; i++) { run.tick(1 / 30, { room: 0, cooperative: true }); room.screens.a.game.run?.advance(1 / 30); room.run(1); }
  const difference = Math.abs(run.elapsed - room.screens.a.game.run.elapsed);
  assert.ok(difference < .25, `difference ${difference}`);
});

test('the companion acts on the host, and leaving the game clears it for guests', () => {
  const room = party();
  const { game } = room.host;
  game.run = game.shared.create(7, 0, 'classic');
  room.run(20);
  const value = { kind: 'door', room: 0, index: 0, seed: 7, start: 0, n: 1 };
  assert.equal(game.shared.actAs({ id: 'ai', position: at, covered: false }, value), true);
  assert.equal(game.shared.actAs({ id: 'ai', position: at, covered: false }, value), false);
  room.run(20);
  assert.equal(room.screens.a.game.run.next, 1);
  assert.equal(room.screens.a.game.shown[0].kind, 'door');
  game.run = null;
  room.run(20);
  assert.equal(room.screens.a.game.run, null);
});
