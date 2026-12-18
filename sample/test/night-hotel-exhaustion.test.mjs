import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCompanionGame } from '../plugins/night-hotel/companion-game.js';
import { createRun } from '../plugins/night-hotel/game.js';
import { readState } from '../plugins/ai-companion/net.js';

test('息切れの動作は、ほかの参加者の画面のAI仲間にも届く', () => {
  const net = readState({ v: '', p: [0, 0, 0, 0], c: 0, n: 1, i: 'hotel-exhaustion', a: { area: 'night-hotel' } });
  assert.equal(net.action.id, 'hotel-exhaustion');
});

test('AI仲間の息切れは、スタミナが尽きるたびに1回だけ知らせる', () => {
  const run = createRun(1, 'local', 1);
  run.state.difficulty = 'hard';
  run.join('ai');
  const bounds = { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };
  const room = { number: 1, bounds, plan: {}, closets: [], colliders: [], drawers: [], circuits: [], sideDoors: [], exit: { x: 0, z: 90 }, spawn: { x: 0, z: 0 } };
  const heard = [];
  const game = createCompanionGame({
    area: 'night-hotel', session: () => ({ state: run.state, rooms: [room], player: { x: 0, z: 50 }, playerId: 'local' }),
    join: () => true, act: () => false, boxes: () => [], reachable: () => true, exhausted: (at) => heard.push(at)
  });
  const body = { id: 'ai', position: { x: 0, y: 0, z: 0 } };
  let shown = 0;
  for (let i = 0; i < 140; i++) if (game.update(body, 'follow', 0.1).action.id === 'hotel-exhaustion') shown++;
  assert.deepEqual(heard, [body.position]);
  assert.ok(shown >= 29 && shown <= 32, `動作は約3秒: ${shown / 10}`);
});
