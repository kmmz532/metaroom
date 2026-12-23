import test from 'node:test';
import assert from 'node:assert/strict';
import { compactAction, createStateGate } from '../src/multiplayer/state-gate.js';

const base = () => ({ p: [1, 0, 2, 0], pose: [0, 0, 0, 0, 0, 0, 0, 0], action: { steps: 3, id: null, look: [0, 0] } });

test('an unchanged state is sent only at the heartbeat', () => {
  const gate = createStateGate({ heartbeat: 0.5 });
  assert.equal(gate.shouldSend(base(), 0), true);
  assert.equal(gate.shouldSend(base(), 0.1), false);
  assert.equal(gate.shouldSend(base(), 0.49), false);
  assert.equal(gate.shouldSend(base(), 0.5), true);
});

test('movement, turning, looking and plugin fields are sent at once', () => {
  const changes = [
    (s) => (s.p[0] += 0.01),
    (s) => (s.p[3] += 0.02),
    (s) => (s.pose[1] = 0.1),
    (s) => (s.action.look = [0.1, 0]),
    (s) => (s.action.steps = 4),
    (s) => (s.action.room = 'garden')
  ];
  for (const change of changes) {
    const gate = createStateGate();
    gate.shouldSend(base(), 0);
    const next = base();
    change(next);
    assert.equal(gate.shouldSend(next, 0.07), true, String(change));
  }
});

test('slow drift is sent once it passes the threshold', () => {
  const gate = createStateGate({ heartbeat: 100 });
  let sent = 0;
  for (let i = 0; i < 100; i++) {
    const state = base();
    state.p[0] += i * 0.0005;
    if (gate.shouldSend(state, i * 0.07)) sent++;
  }
  assert.ok(sent >= 19 && sent <= 25, `${sent}`);
});

test('emote time and the blink clock advance without being sent, but a restart is sent', () => {
  const gate = createStateGate();
  const at = (t, now) => ({ ...base(), action: { id: 'wave', t, blend: t, blinkClock: [1, now * 1000], look: [0, 0] } });
  assert.equal(gate.shouldSend(at(0, 0), 0), true);
  assert.equal(gate.shouldSend(at(0.2, 0.2), 0.2), false);
  assert.equal(gate.shouldSend(at(0, 0.3), 0.3), true);
});

test('reset sends the next state', () => {
  const gate = createStateGate();
  gate.shouldSend(base(), 0);
  gate.reset();
  assert.equal(gate.shouldSend(base(), 0.01), true);
});

test('compactAction drops only core fields that hold their default', () => {
  const action = {
    steps: 0, id: null, t: 0, floor: false, tuck: 0, blink: true, look: [0, 0], face: {}, hidden: [], params: null,
    avatarScale: 1, carry: null, room: 'room'
  };
  assert.deepEqual(compactAction(action), { steps: 0, carry: null, room: 'room' });
  assert.deepEqual(compactAction({ blink: false, look: [0, 0.1], hidden: [2] }), { blink: false, look: [0, 0.1], hidden: [2] });
  assert.deepEqual(compactAction({ avatarScale: 1.25 }), { avatarScale: 1.25 });
  assert.equal(compactAction(null), null);
});
