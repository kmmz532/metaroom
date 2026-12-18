import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBody } from '../sample/plugins/ai-companion/body.js';
import { readOrder } from '../sample/plugins/ai-companion/orders.js';
import { createStyle, DEFAULT_STYLE } from '../sample/plugins/ai-companion/style.js';
import { createTricks } from '../sample/plugins/ai-companion/tricks.js';

test('the four lobby styles are read from chat and auto is the default', () => {
  assert.equal(DEFAULT_STYLE, 'auto');
  for (const [text, id] of [['歩き回って', 'wander'], ['walk around', 'wander'], ['おまかせ', 'auto'], ['好きにしていいよ', 'auto'], ['ついてきて', 'follow'], ['待って', 'wait']])
    assert.equal(readOrder(text), id, text);
});

test('auto follows a moving player, roams freely while they rest and returns when they leave', () => {
  const style = createStyle({ idleSeconds: 2 });
  const self = { x: 0, z: 1 };
  const player = { x: 0, z: 0 };
  for (let i = 0; i < 30; i++) {
    player.z -= 0.05;
    assert.equal(style.decide('auto', 1 / 30, player, self), 'follow');
  }
  let want;
  for (let i = 0; i < 90; i++) want = style.decide('auto', 1 / 30, player, self);
  assert.equal(want, 'roam');
  assert.deepEqual(style.anchor, { x: player.x, z: player.z });
  assert.equal(style.decide('auto', 1 / 30, player, { x: 0, z: 30 }), 'roam');
  player.z -= 5;
  assert.equal(style.decide('auto', 1 / 30, player, self), 'follow');
  assert.equal(style.decide('wait', 1 / 30, player, self), 'stay');
  assert.equal(style.decide('follow', 1 / 30, player, self), 'follow');
});

test('quiet roaming around an anchor ends silently and pauses at each spot', () => {
  const tricks = createTricks({ durationOf: () => 2, random: () => 0.5 });
  const world = { boxes: () => [], bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 } };
  tricks.start({ id: 'wander', seconds: 3, quiet: true, origin: { x: 1, z: 1 } });
  assert.ok(tricks.roaming());
  const at = { x: 1, z: 1 };
  const first = tricks.update(0.1, at, { x: 4, z: 4 }, world).patch.goal;
  assert.ok(Math.hypot(first.x - 1, first.z - 1) <= 2.8);
  Object.assign(at, first);
  assert.equal(tricks.update(0.1, at, { x: 4, z: 4 }, world).patch.goal, null);
  let said;
  for (let i = 0; i < 40 && tricks.active(); i++) said = tricks.update(0.1, at, { x: 4, z: 4 }, world).say;
  assert.equal(tricks.active(), false);
  assert.equal(said, null);
});

test('a follower keeps walking with a player who walks steadily', () => {
  const player = { group: new THREE.Group() };
  const friend = player.group.position;
  const body = createBody({ id: 'ai', scene: new THREE.Scene(), player, renderer: null, models: [], onStep() {} });
  const world = { boxes: () => [], bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 } };
  body.update(0, { place: true }, world);
  let stops = 0, moving = false;
  for (let i = 0; i < 300; i++) {
    friend.z -= 1.4 / 30;
    const before = body.record.position.clone();
    body.update(1 / 30, { friend: { position: friend, yaw: Math.PI }, goal: friend, reach: 1.6 }, world);
    const now = body.record.position.distanceTo(before) > 1e-4;
    if (i > 60 && moving && !now) stops++;
    moving = now;
  }
  assert.ok(stops <= 1, String(stops));
  assert.ok(body.record.position.distanceTo(friend) < 2.5);
});
