import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHostedCharacters, STALE_SECONDS } from '../src/multiplayer/hosted-characters.js';
import { cleanState, packAction, packPose } from '../src/multiplayer/remote-action.js';

function pair() {
  let time = 0;
  const host = createHostedCharacters({ now: () => time });
  const guest = createHostedCharacters({ now: () => time });
  const sent = [];
  return {
    host,
    guest,
    sent,
    advance: (seconds) => (time += seconds * 1000),
    tick: () =>
      host.send({
        prepare: (_id, { position, heading, pose, action }) => ({
          p: [position.x, position.y, position.z, heading],
          pose: packPose(pose),
          action: packAction(action)
        }),
        state: (id, message) => {
          sent.push(id);
          guest.receive(id, cleanState(message));
        },
        leave: (id) => {
          sent.push(`leave:${id}`);
          guest.drop(id);
        }
      })
  };
}

test('ホストが動かす人物は、参加者と同じ形で届き、変化がない間は送らない', () => {
  const { host, guest, sent, advance, tick } = pair();
  const body = { position: { x: 1, y: 0, z: 2 }, heading: 0.5, pose: [0, 0, 0, 0, 1, 0, 0, 7], action: { steps: 3, look: [0.12345, 0] } };
  host.register('npc', () => body);
  const shown = guest.register('npc', () => null);
  assert.equal(shown.received(), null);
  tick();
  assert.deepEqual(shown.received().p, [1, 0, 2, 0.5]);
  assert.deepEqual([shown.received().action.steps, shown.received().action.look], [3, [0.123, 0]]);
  advance(0.1);
  tick();
  assert.equal(sent.length, 1);
  host.resend();
  tick();
  assert.equal(sent.length, 2);
  body.position.x = 3;
  advance(0.1);
  tick();
  assert.equal(shown.received().p[0], 3);
});

test('いなくなった人物は一度だけ知らせ、届かなくなった人物は隠す', () => {
  const { host, guest, sent, advance, tick } = pair();
  let body = { position: { x: 0, y: 0, z: 0 }, heading: 0, pose: [], action: {} };
  host.register('npc', () => body);
  const shown = guest.register('npc', () => null);
  tick();
  const kept = body;
  body = null;
  tick();
  tick();
  assert.deepEqual(sent, ['npc', 'leave:npc']);
  assert.equal(shown.received(), null);
  body = kept;
  tick();
  assert.ok(shown.received());
  advance(STALE_SECONDS + 0.1);
  assert.equal(shown.received(), null);
});

test('登録していない人物の状態は受け付けず、同じ名前は二重に登録できない', () => {
  const { guest } = pair();
  guest.receive('unknown', {});
  assert.equal(guest.has('unknown'), false);
  const npc = guest.register('npc', () => null);
  assert.throws(() => guest.register('npc', () => null));
  npc.dispose();
  assert.equal(guest.has('npc'), false);
});
