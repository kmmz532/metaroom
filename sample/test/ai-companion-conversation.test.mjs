import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { answersChoice, buildConversationMessages, choiceOptions, wantsAction, worldQuestion } from '../plugins/ai-companion/conversation.js';
import { chooseSeat, nearbySeats, readSeatOrder } from '../plugins/ai-companion/seating.js';
import { createBody } from '../plugins/ai-companion/body.js';
import { createKit, bench } from '../rooms/garden/kit.js';
import { seatFront } from '../../src/player/sitting.js';
import { createBrain } from '../plugins/ai-companion/brain.js';
import { addressed } from '../plugins/ai-companion/net.js';

test('ordinary preference questions stay conversational, while natural requests still select action tools', () => {
  const question = 'ラーメンとうどんどっちがいい？';
  assert.equal(wantsAction(question), false);
  assert.equal(worldQuestion(question), false);
  const choices = choiceOptions(question);
  assert.deepEqual(choices, ['ラーメン', 'うどん']);
  assert.equal(answersChoice('噴水の周りを散歩しよう。', choices), false);
  assert.equal(answersChoice('うどんかな。', choices), true);
  const messages = buildConversationMessages({ system: 'Reply directly', name: 'AI', text: question });
  assert.deepEqual(messages.map(m => m.role), ['system', 'user']);
  assert.equal(messages.at(-1).content, question);
  for (const text of ['すわって', '近くのベンチに座って', 'ジャンプしてから手を振って', 'ちょっと待ってて', 'こっちに来てくれる？'])
    assert.ok(wantsAction(text), text);
  assert.equal(wantsAction('近くにベンチあるでしょう？'), false);
  assert.ok(worldQuestion('近くにベンチあるでしょう？'));
});

test('named seating requests are direct, bench-specific, and do not mistake conversation for a command', () => {
  assert.deepEqual(readSeatOrder(addressed('とりぴぃ、すわって', true, 'とりぴぃ')), { tool: 'sit', args: {} });
  assert.deepEqual(readSeatOrder('近くのベンチに座って'), { tool: 'sit', args: { target: 'bench' } });
  assert.deepEqual(readSeatOrder('ベンチに座ろう'), { tool: 'sit', args: { target: 'bench' } });
  assert.deepEqual(readSeatOrder('立って'), { tool: 'stand', args: {} });
  for (const text of ['座るのって楽だよね', '近くにベンチあるでしょう？', '座らないで', '私が座ってもいい？', '座ってから手を振って']) assert.equal(readSeatOrder(text), null, text);
});

test('real garden bench dimensions: approach from behind, pick an available seat near the speaker, sit and stand', async () => {
  const m = { wood: new THREE.MeshBasicMaterial(), metal: new THREE.MeshBasicMaterial() };
  const kit = createKit(new THREE.Group(), { x: 0, z: 0 }, m);
  bench(kit, m, 0, 0, { length: 2.4, faceYaw: Math.PI / 2, seats: 3, spacing: .8 });
  bench(kit, m, 7, 0, { length: 2.4, faceYaw: Math.PI / 2, seats: 3, spacing: .8 });
  const bounds = { minX: -12, maxX: 12, minZ: -12, maxZ: 12 };
  const world = { boxes: kit.colliders, bounds };
  const from = { x: -2, z: .4 }, speaker = { x: .8, z: .6 };
  const occupied = seat => seat === kit.seats[2];
  const chosen = chooseSeat(kit.seats, from, speaker, world, { occupied, target: 'bench' });
  assert.ok(chosen);
  assert.equal(chosen.kind, 'bench');
  assert.ok(chosen.x < 2 && chosen.wz !== kit.seats[2].wz);
  assert.ok(seatFront(chosen).x > .325 + .22);
  assert.deepEqual(nearbySeats(kit.seats, speaker, occupied), { count: 6, available: 5, benches: 6, freeBenches: 5 });
  const body = createBody({ id: 'test', scene: new THREE.Scene(), player: { group: new THREE.Group() }, renderer: null, models: [], onStep() {} });
  await body.setAvatar(null);
  const friend = { position: new THREE.Vector3(from.x, 0, from.z), yaw: 0 };
  const intent = { friend, action: { area: 'garden' } };
  const walkingWorld = { boxes: () => kit.colliders, bounds };
  body.update(0, { ...intent, place: true }, walkingWorld);
  assert.ok(body.sit(chosen));
  for (let i = 0; i < 1800 && body.seatStatus() !== 'done'; i++) body.update(1/60, intent, walkingWorld);
  assert.equal(body.seatStatus(), 'done');
  assert.equal(body.record.seated, 1);
  body.stand();
  for (let i = 0; i < 120; i++) body.update(1/60, intent, walkingWorld);
  assert.equal(body.seat, null);
  assert.ok(Math.abs(body.record.position.x - seatFront(chosen).x) < .01);
  body.dispose();
});

test('lost WebGPU or stuck inference resolves pending replies and reinitializes once', async () => {
  const workers = [];
  const states = [];
  const brain = createBrain({ spawn: () => { const w = { terminate(){this.ended=true;}, postMessage(){} }; workers.push(w); return w; },
    gpu: () => ({}), replyMs: 20, stalledMs: 1000, onStatus: state => states.push(state) });
  brain.start();
  workers[0].onmessage({ data: { type: 'ready' } });
  const first = brain.reply([]);
  workers[0].onmessage({ data: { type: 'device-lost', message: 'WebGPU device lost' } });
  assert.equal(await first, '');
  assert.equal(brain.status(), 'recovering');
  assert.ok(workers[0].ended);
  workers[1].onmessage({ data: { type: 'ready' } });
  assert.equal(await brain.reply([]), '');
  assert.equal(brain.status(), 'failed');
  assert.equal(brain.lastError(), 'Inference timed out');
  assert.deepEqual(states, ['loading','ready','recovering','ready','failed']);
  brain.stop();
});

test('a new user turn cancels stale generation without restarting the model', async () => {
  const sent = [];
  const worker = { postMessage(value) { sent.push(value); }, terminate() {} };
  const brain = createBrain({ spawn: () => worker, gpu: () => ({}) });
  brain.start();
  worker.onmessage({ data: { type: 'ready' } });
  const idle = brain.reply([{ role:'user', content:'idle' }]);
  assert.deepEqual(sent[0], { type: 'initialize', modelId: brain.model().id });
  const first = sent[1].id;
  brain.cancel();
  assert.equal(await idle, '');
  assert.deepEqual(sent[2], { type: 'cancel', id: first });
  const user = brain.reply([{ role:'user', content:'ラーメンとうどんどっちがいい？' }]);
  worker.onmessage({ data: { type: 'reply', id: first, text:'噴水に行こう' } });
  worker.onmessage({ data: { type: 'reply', id: sent[3].id, text:'うどんかな' } });
  assert.equal(await user, 'うどんかな');
  assert.equal(brain.status(), 'ready');
  brain.stop();
});
