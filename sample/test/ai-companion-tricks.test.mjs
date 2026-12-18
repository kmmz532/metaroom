import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import ja from '../plugins/ai-companion/lang/ja_jp.json' with { type: 'json' };
import { createBody } from '../plugins/ai-companion/body.js';
import { readOrder } from '../plugins/ai-companion/orders.js';
import { answerEmote, createTricks, readTrick } from '../plugins/ai-companion/tricks.js';

const durationOf = () => 2;

test('requested tricks are read from chat and ordinary talk is ignored', () => {
  const asks = {
    circle: ['僕の周りを一周してみて', '私のまわりをぐるぐる歩いて', '周りを回ってみて', '一周して'],
    spin: ['くるっと回って', 'その場で回って', 'くるくるして'],
    jump: ['ジャンプして', 'ジャンプしてみて', '跳んでみて'],
    wave: ['手を振って', '手振ってみて'],
    cheer: ['バンザイして', 'ばんざい！'],
    clap: ['拍手して'],
    wander: ['うろうろして', '適当に歩いてて']
  };
  for (const [id, texts] of Object.entries(asks)) for (const text of texts) assert.equal(readTrick(text)?.id, id, text);
  assert.equal(readTrick('僕の周りを3周して').count, 3);
  for (const text of ['周りが暗いね', 'ジャンプしなくていいよ', '手を振ってたね', 'さっき一周したね', '拍手の音がする', 'ついてきて', '鍵を探して', '周りを調べて'])
    assert.equal(readTrick(text), null, text);
  assert.equal(readOrder('周りを調べて', { calm: true }), 'search');
});

test('a wave is always returned, other emotes only sometimes', () => {
  assert.equal(answerEmote('wave', () => 0.99), 'wave');
  assert.equal(answerEmote('cheer', () => 0.99), null);
  assert.equal(answerEmote('clap', () => 0), 'cheer');
  assert.equal(answerEmote('point', () => 0), null);
  const tricks = createTricks({ durationOf });
  tricks.notice('wave');
  assert.equal(tricks.update(0.3, {}, {}).patch.emote, undefined);
  assert.equal(tricks.update(0.4, {}, {}).patch.emote, 'wave');
});

function circle(boxes) {
  const scene = new THREE.Scene();
  const player = { group: new THREE.Group() };
  const friend = player.group.position.set(0.5, 0, -0.4);
  const body = createBody({ id: 'ai', scene, player, renderer: null, models: [], onStep() {} });
  const world = { boxes: () => boxes, bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 } };
  body.update(0, { place: true }, world);
  const tricks = createTricks({ durationOf });
  tricks.start({ id: 'circle', count: 1 });
  let nearest = Infinity;
  for (let time = 0; time < 30; time += 1 / 30) {
    const { patch, say } = tricks.update(1 / 30, body.record.position, friend);
    if (say) return { say, time, nearest };
    body.update(1 / 30, patch, world);
    nearest = Math.min(nearest, body.record.position.distanceTo(friend));
  }
  return { say: null, nearest };
}

test('the companion walks once around the player and gives up when the way is blocked', () => {
  const open = circle([]);
  assert.equal(open.say, 'circled');
  assert.ok(open.time > 2 && open.time < 12, String(open.time));
  assert.ok(open.nearest > 0.45, String(open.nearest));
  const wall = circle([{ minX: -5, maxX: 5, minZ: -1.2, maxZ: -0.9 }, { minX: -5, maxX: 5, minZ: 0.1, maxZ: 0.4 }]);
  assert.equal(wall.say, 'circleBlocked');
});

test('wandering stays near its start, avoids furniture and ends by itself', () => {
  const player = { group: new THREE.Group() };
  const friend = player.group.position;
  const body = createBody({ id: 'ai', scene: new THREE.Scene(), player, renderer: null, models: [], onStep() {} });
  const box = { minX: 1.5, maxX: 2.2, minZ: -0.5, maxZ: 0.5 };
  const world = { boxes: () => [box], bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 } };
  body.update(0, { place: true }, world);
  const origin = body.record.position.clone();
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tricks = createTricks({ durationOf, random });
  tricks.start(readTrick('うろうろして'));
  let walked = 0;
  for (let time = 0; time < 15; time += 1 / 30) {
    const before = body.record.position.clone();
    const { patch, say } = tricks.update(1 / 30, body.record.position, friend, world);
    if (say) {
      assert.equal(say, 'wanderDone');
      assert.ok(walked > 2, String(walked));
      return;
    }
    body.update(1 / 30, patch, world);
    const { x, z } = body.record.position;
    walked += body.record.position.distanceTo(before);
    assert.ok(body.record.position.distanceTo(origin) < 3.2);
    assert.ok(!(x > box.minX && x < box.maxX && z > box.minZ && z < box.maxZ));
  }
  assert.fail('did not end');
});

test('every trick has its reply in the language files', () => {
  for (const key of ['circle', 'spin', 'jump', 'wander', 'emote', 'later', 'circled', 'circleBlocked', 'wanderDone', 'wanderBlocked'])
    assert.ok(ja[`aiCompanion.trick.${key}`], key);
});

test('a requested jump uses the same jump as the player and lands once per count', () => {
  const body = createBody({ id: 'ai', scene: new THREE.Scene(), player: { group: new THREE.Group() }, renderer: null, models: [], onStep() {} });
  const world = { boxes: () => [], bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 } };
  body.update(0, { place: true }, world);
  const tricks = createTricks({ durationOf });
  tricks.start({ id: 'jump', count: 2 });
  let hops = 0, airborne = false;
  for (let time = 0; time < 4; time += 1 / 30) {
    body.update(1 / 30, tricks.update(1 / 30, body.record.position, { x: 0, z: 0 }).patch, world);
    const up = body.record.position.y > 0;
    if (up && !airborne) hops++;
    airborne = up;
  }
  assert.equal(hops, 2);
  assert.equal(body.record.position.y, 0);
});

test('a companion standing against a corner follows its path around it', () => {
  const box = { minX: 0, maxX: 3, minZ: -0.1, maxZ: 0.1 };
  const world = { boxes: () => [box], bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 } };
  for (const x of [-0.15, -0.08, 0, 0.05]) for (const gap of [0.08, 0.15, 0.2]) {
    const body = createBody({ id: 'ai', scene: new THREE.Scene(), player: { group: new THREE.Group() }, renderer: null, models: [], onStep() {} });
    body.update(0, { place: true }, world);
    body.record.position.set(x, 0, box.minZ - gap);
    const goal = { x: 0.4, z: 2 };
    for (let i = 0; i < 200; i++) body.update(1 / 20, { goal, reach: 0.3 }, world);
    assert.ok(Math.hypot(body.record.position.x - goal.x, body.record.position.z - goal.z) <= 0.31, `${x}, ${gap}: ${body.record.position.toArray()}`);
  }
});
