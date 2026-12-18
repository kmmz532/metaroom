import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBallPlay } from '../plugins/ai-companion/ball-play.js';
import { createBody } from '../plugins/ai-companion/body.js';

function setup() {
  const strikes = [];
  const ball = {
    radius: 0.23, position: new THREE.Vector3(2, 0.23, 2), velocity: new THREE.Vector3(), held: false,
    loose: () => !ball.held,
    strike(yaw, speed) { strikes.push({ yaw, speed }); ball.velocity.set(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed); return Promise.resolve(true); }
  };
  const player = { group: new THREE.Group() };
  const body = createBody({ id: 'ai', scene: new THREE.Scene(), player, renderer: null, models: [], onStep() {} });
  const world = { boxes: () => [], bounds: { minX: -10, maxX: 10, minZ: -10, maxZ: 10 } };
  const friend = player.group.position;
  body.update(0, { place: true }, world);
  const play = createBallPlay();
  const kicks = [];
  let nearest = Infinity;
  const run = (seconds, enabled = true) => {
    for (let i = 0; i < seconds * 60; i++) {
      const dt = 1 / 60;
      const patch = play.update(dt, { balls: [ball], self: { position: body.record.position, heading: body.record.heading, height: 1.56 }, friend, enabled });
      const { ballKick = 0, ...motion } = patch ?? {};
      if (ballKick) kicks.push(ballKick);
      body.update(dt, { goal: null, ...motion, action: { ballKick } }, world);
      nearest = Math.min(nearest, Math.hypot(ball.position.x - body.record.position.x, ball.position.z - body.record.position.z));
      ball.position.addScaledVector(ball.velocity, dt);
      ball.velocity.multiplyScalar(Math.exp(-2 * dt));
    }
  };
  return { ball, play, body, friend, strikes, kicks, run, nearest: () => nearest };
}

test('a ball the player kicks is chased and kicked back toward them, again and again', () => {
  const s = setup();
  s.run(1);
  assert.equal(s.play.active(), false);
  for (let round = 1; round <= 4; round++) {
    s.ball.velocity.set(...[[4, 0, 2], [-5, 0, 1], [1, 0, -6], [-3, 0, 5]][round - 1]);
    for (let i = 0; i < 120 && s.strikes.length < round; i++) s.run(0.1);
    assert.equal(s.strikes.length, round);
    const { yaw } = s.strikes.at(-1);
    const to = s.friend.clone().sub(s.ball.position).setY(0).normalize();
    assert.ok(to.x * Math.sin(yaw) + to.z * Math.cos(yaw) > 0.97);
    s.run(3);
    // 自分の蹴りには反応せず、相手が蹴るのを待つ
    assert.equal(s.strikes.length, round);
    assert.ok(s.play.active());
  }
  assert.ok(s.nearest() > 0.3, `walked over the ball: ${s.nearest()}`);
  assert.ok(s.kicks.length > 40 && Math.max(...s.kicks) < 1);
  s.run(15);
  assert.equal(s.play.active(), false);
});

test('a ball taken away or a change of orders ends the game', () => {
  const s = setup();
  assert.ok(s.play.invite([s.ball], s.body.record.position, s.friend));
  s.ball.held = true;
  s.run(0.1);
  assert.equal(s.play.active(), false);
  assert.equal(s.play.invite([s.ball], s.body.record.position, s.friend), false);
  s.ball.held = false;
  assert.ok(s.play.invite([s.ball], s.body.record.position, s.friend));
  s.run(0.1, false);
  assert.equal(s.play.active(), false);
  assert.equal(s.strikes.length, 0);
});
