import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBody } from '../sample/plugins/ai-companion/body.js';
import { readOrder } from '../sample/plugins/ai-companion/orders.js';
import { answerEmote, createTricks, readTrick } from '../sample/plugins/ai-companion/tricks.js';

const durationOf = () => 2;

test('requested tricks are read from chat and ordinary talk is ignored', () => {
  const asks = {
    circle: ['僕の周りを一周してみて', '私のまわりをぐるぐる歩いて', '周りを回ってみて', '一周して'],
    spin: ['くるっと回って', 'その場で回って', 'くるくるして'],
    jump: ['ジャンプして', 'ジャンプしてみて', '跳んでみて'],
    wave: ['手を振って', '手振ってみて'],
    cheer: ['バンザイして', 'ばんざい！'],
    clap: ['拍手して']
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
