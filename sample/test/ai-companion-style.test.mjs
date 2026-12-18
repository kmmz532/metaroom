import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBody } from '../plugins/ai-companion/body.js';
import { readOrder } from '../plugins/ai-companion/orders.js';
import { createStyle, DEFAULT_STYLE } from '../plugins/ai-companion/style.js';
import { createTricks } from '../plugins/ai-companion/tricks.js';

test('the four lobby styles are read from chat and auto is the default', () => {
  assert.equal(DEFAULT_STYLE, 'auto');
  for (const [text, id] of [['歩き回って', 'wander'], ['walk around', 'wander'], ['おまかせ', 'auto'], ['好きにしていいよ', 'auto'], ['ついてきて', 'follow'], ['待って', 'wait']])
    assert.equal(readOrder(text), id, text);
});

test('auto roams freely and never follows, however far the player goes', () => {
  const style = createStyle();
  const self = { x: 0, z: 1 };
  for (let i = 0; i < 300; i++) {
    self.x += 0.1;
    assert.equal(style.decide('auto', self), 'roam');
  }
  style.reset();
  assert.equal(style.decide('wander', { x: 2, z: 3 }), 'roam');
  assert.deepEqual(style.anchor, { x: 2, z: 3 });
  assert.equal(style.decide('wait', self), 'stay');
  assert.equal(style.decide('follow', self), 'follow');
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
