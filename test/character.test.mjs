import assert from 'node:assert/strict';
import test from 'node:test';
import { createCharacter, worldMove } from '../src/player/character.js';
import { wrapAngle } from '../src/util.js';

const bow = { duration: 1 };
const state = ({ actor, pose, action }) => ({ p: [...actor.position.toArray(), actor.rotation.y], pose: pose(), action: action() });

test('操作する人とAIは、同じ入力で同じ動きになる', () => {
  const player = createCharacter({ movement: { view: { firstPerson: () => false, secondPerson: () => false, yaw: () => Math.PI / 2 } } });
  const ai = createCharacter();
  for (let i = 0; i < 60; i++) {
    player.animate(1 / 60, player.step(1 / 60, { forward: 1, right: 0 }));
    ai.animate(1 / 60, ai.step(1 / 60, worldMove(1, 0)));
  }
  assert.ok(player.actor.position.x > 1);
  assert.ok(player.actor.position.distanceTo(ai.actor.position) < 1e-9);
  player.pose().forEach((v, i) => assert.ok(Math.abs(v - ai.pose()[i]) < 1e-9));
});

test('速さを渡した移動も、プレイヤーと同じ当たり判定で止まる', () => {
  const box = { minX: 1, maxX: 2, minZ: -1, maxZ: 1 };
  const ai = createCharacter({
    movement: { world: { ceiling: 3, clampToRoom: () => true, colliders: () => [box], supports: () => [] } }
  });
  for (let i = 0; i < 120; i++) ai.step(1 / 60, worldMove(1, 0, { speed: 2 }));
  assert.ok(Math.abs(ai.actor.position.x - 0.75) < 1e-9);
});

test('送った状態を受け取ると、同じ位置・姿勢・動作になる', () => {
  const steps = [];
  const sender = createCharacter({ resolveEmote: (id) => (id === 'bow' ? bow : null) });
  const remote = createCharacter({ onStep: (run, side) => steps.push(side) });
  let at = 0;
  for (let i = 0; i < 120; i++) {
    sender.animate(1 / 60, sender.step(1 / 60, i < 90 ? worldMove(0, 1) : null));
    if (i % 4 === 0) remote.receive({ ...state(sender), time: (at = (i * 1000) / 60) });
    remote.follow(1 / 60);
  }
  for (let i = 0; i < 60; i++) remote.follow(1 / 60);
  assert.ok(remote.actor.position.distanceTo(sender.actor.position) < 1e-3);
  assert.ok(steps.length >= 2);
  sender.act('bow');
  sender.animate(0.2, false);
  remote.receive({ ...state(sender), time: at + 1000 });
  for (let i = 0; i < 20; i++) remote.follow(1 / 60);
  assert.deepEqual([remote.action().id, remote.action().t], ['bow', 0.2]);
  sender.reset();
  sender.actor.position.x = 30;
  remote.receive({ ...state(sender), time: at + 1100 });
  for (let i = 0; i < 20; i++) remote.follow(1 / 60);
  assert.equal(remote.actor.position.x, 30);
});

test('Remoteの補間中だけ継続描画が必要になる', () => {
  const remote = createCharacter();
  remote.receive({ p: [0, 0, 0, 0], pose: [0, 0, 0, 0, 0, 0, 0, 0], action: {}, time: 0 });
  assert.equal(remote.follow(1 / 60), false);
  remote.receive({ p: [1, 0, 0, 0], pose: [0, 0, 0, 0, 1, 0, 0, 1], action: {}, time: 100 });
  let wasInterpolating = false;
  let settled = false;
  for (let i = 0; i < 240; i++) {
    const active = remote.follow(1 / 60);
    wasInterpolating ||= active;
    if (wasInterpolating && !active) { settled = true; break; }
  }
  assert.equal(wasInterpolating, true);
  assert.equal(settled, true);
});

test('続けて頼まれた動作は一度だけ行い、頼み直すとまた始める', () => {
  const ai = createCharacter({ resolveEmote: () => bow });
  for (let i = 0; i < 15; i++) {
    ai.act('bow');
    ai.animate(0.1, false);
  }
  assert.equal(ai.action().id, null);
  ai.act(null);
  ai.act('bow');
  assert.equal(ai.action().id, 'bow');
});

test('AIも、プレイヤーと同じジャンプをする', () => {
  const ai = createCharacter();
  ai.movement.startJump();
  let top = 0;
  for (let i = 0; i < 120; i++) {
    ai.step(1 / 60, null);
    top = Math.max(top, ai.actor.position.y);
  }
  assert.ok(top > 0.5);
  assert.equal(ai.actor.position.y, 0);
});

test('状態が毎秒10回しか届かなくても、足の運びは一定の速さに見え、止まれば止まる', () => {
  const sender = createCharacter();
  let clock = 0;
  const remote = createCharacter({ now: () => clock });
  const rates = [];
  let last = 0;
  let before = 0;
  let actual = 0;
  const frame = (i, move) => {
    sender.animate(1 / 60, sender.step(1 / 60, move));
    clock = (i * 1000) / 60;
    const pose = sender.pose();
    actual = pose[7] - before;
    before = pose[7];
    pose[7] %= 2 * Math.PI;
    if (i % 6 === 0) remote.receive({ p: [...sender.actor.position.toArray(), 0], pose, action: sender.action(), time: (i * 1000) / 60 });
    remote.follow(1 / 60);
    const shown = remote.pose()[7];
    const moved = wrapAngle(shown - last);
    last = shown;
    return moved;
  };
  for (let i = 0; i < 300; i++) {
    const moved = frame(i, worldMove(0, 1, { speed: 4.2 }));
    if (i > 120) rates.push(moved / actual);
  }
  assert.ok(Math.min(...rates) > 0.9 && Math.max(...rates) < 1.1, `${Math.min(...rates)}〜${Math.max(...rates)}`);
  let moved;
  for (let i = 300; i < 420; i++) moved = frame(i, null);
  assert.ok(Math.abs(moved) < 1e-3);
});

test('届く間隔が揺れて一部が欠けても、歩いている人は一定の速さで進み、足は逆に回らない', () => {
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sender = createCharacter();
  // dt だけで進める。実時計を使うと、実行の遅さで結果が変わる
  const remote = createCharacter({ now: () => 0 });
  const queue = [];
  let due = 0;
  let last = null;
  let slowest = Infinity;
  let lastZ = 0;
  const speeds = [];
  for (let i = 0; i < 1800; i++) {
    const now = (i * 1000) / 60;
    sender.animate(1 / 60, sender.step(1 / 60, worldMove(0, 1, { speed: 2.15 })));
    if (i % 4 === 0 && random() > 0.1) {
      const pose = sender.pose();
      pose[7] %= 2 * Math.PI;
      due = Math.max(due, now + 80 + random() * 60);
      queue.push({ due, state: { p: [...sender.actor.position.toArray(), 0], pose, action: sender.action(), time: now } });
    }
    while (queue[0]?.due <= now) remote.receive(queue.shift().state);
    remote.follow(1 / 60);
    const phase = remote.pose()?.[7];
    if (last !== null && i > 120) slowest = Math.min(slowest, wrapAngle(phase - last));
    last = phase ?? null;
    if (i > 180) speeds.push((remote.actor.position.z - lastZ) * 60);
    lastZ = remote.actor.position.z;
  }
  assert.ok(slowest >= 0, String(slowest));
  speeds.sort((a, b) => a - b);
  // 欠落が続いたときは一瞬待つため、両端の 3% を除いて比べる
  const at = (share) => speeds[Math.floor(speeds.length * share)];
  assert.ok(at(0.03) > 2 && at(0.97) < 2.7, `${at(0.03)}〜${at(0.97)}`);
});

test('Realtime remote playback advances while presentation frames are idle', () => {
  let time = 1000;
  const makeState = () => ({
    p: [0, 0, 0, 0],
    pose: [0, 0, 0, 0, 0, 0, 0, 0],
    action: { id: 'bow', t: 0 },
    time: 700
  });
  const realtime = createCharacter({ now: () => time });
  realtime.receive(makeState());
  realtime.follow(0, true);
  const initialAge = realtime.actionAge();
  time += 500;
  assert.ok(realtime.actionAge() - initialAge >= 0.49, String(realtime.actionAge()));
  realtime.follow(0, true);
  assert.ok(realtime.actionAge() >= 0.4, String(realtime.actionAge()));

  let manualTime = 1000;
  const manual = createCharacter({ now: () => manualTime });
  manual.receive(makeState());
  manual.follow(0, false);
  const manualAge = manual.actionAge();
  manualTime += 500;
  assert.equal(manual.actionAge(), manualAge, 'the legacy dt-based path does not read wall-clock time');
});
