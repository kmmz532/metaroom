import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as api from '../plugins/night-hotel/api/index.js';

test('stamina is isolated per game and may use a registered game-specific action id', () => {
  const hotel = api.createStamina();
  const other = api.createStamina({ actionId: 'other-exhaustion' });
  other.fright();
  assert.equal(other.action.id, 'other-exhaustion');
  assert.equal(hotel.value, 100);
  assert.equal(hotel.action, null);
  hotel.fright();
  assert.equal(hotel.action.id, api.EXHAUSTION_ACTION);
  assert.equal(hotel.exhausted, api.EXHAUSTION_SECONDS);
});
test('failure timeline is independent of a world and respects reduced motion', () => {
  assert.equal(api.failureFrame(0).stage, 'attack');
  assert.equal(api.failureFrame(3.4).ready, true);
  assert.equal(api.failureFrame(1.79, true).ready, false);
  assert.equal(api.failureFrame(1.8, true).ready, true);
});
test('an interaction requires a nearby unobstructed target', () => {
  const at = { x: 0, z: 0 };
  const target = { x: 1, z: 0 };
  const wall = { minX: .45, maxX: .55, minZ: -.4, maxZ: .4 };
  assert.equal(api.shortApproach(at, target, 1.45), true);
  assert.equal(api.clearApproach(at, target, [wall]), false);
  assert.equal(api.clearApproach(at, target, []), true);
  assert.equal(api.shortApproach(at, { x: 2, z: 0 }, 1.45), false);
});

test('a sound is quieter with distance and heard from the side it is on', () => {
  const here = { x: 0, z: 0 };
  assert.equal(api.hearFrom(here, 0, { x: 0, z: 4 }).gain, 0.5);
  assert.ok(api.hearFrom(here, 0, { x: 0, z: 8 }).gain < 0.5);
  // Looking along +Z, +X is on the left.
  assert.ok(api.hearFrom(here, 0, { x: 3, z: 0 }).pan < -0.8);
  assert.ok(api.hearFrom(here, Math.PI, { x: 3, z: 0 }).pan > 0.8);
});
test('an automatic walk reaches its target, and placing resets the pose and the view', () => {
  const calls = [];
  const player = {
    group: new THREE.Group(), emote: { id: null }, firstPerson: () => false,
    sitting: { reset: () => calls.push('sitting') }, gait: { advance() {} },
    movement: { resetPosture: () => calls.push('posture'), resolveCollisions: (p) => { if (p.x > 1) p.x = 1; } },
    view: { state: { yaw: 0 }, setYaw(yaw) { this.state.yaw = yaw; }, setPitch() {} }
  };
  const stage = api.createStageActor(player);
  stage.place({ x: 0, z: 0 }, 1);
  assert.deepEqual(calls, ['sitting', 'posture']);
  assert.equal(player.view.state.yaw, 1);
  let frames = 0;
  while (!stage.walkTo({ x: 0.9, z: 0 }, 1 / 60) && frames < 200) frames++;
  assert.ok(Math.abs(player.group.position.x - 0.9) < 0.015 && frames < 60);
  assert.equal(stage.approachClear({ x: 0, z: 0 }, { x: 0.9, z: 0 }), true);
  assert.equal(stage.approachClear({ x: 0, z: 0 }, { x: 1.5, z: 0 }), false);
});
test('a spectator follows the heading only in first person and keeps the own look', () => {
  const frames = [];
  const view = { state: { yaw: 0.2, pitch: 0.1, mode: 1 }, setYaw(v) { this.state.yaw = v; }, setPitch(v) { this.state.pitch = v; },
    update(frame) { const p = { x: 9, y: 9, z: 0 }; frame.clamp(p); frames.push([this.state.yaw, p]); } };
  const spectator = api.createSpectatorView({ view, photo: { state: { active: false } } });
  const target = { position: new THREE.Vector3(), avatarHeight: 1.6, heading: 2 };
  const options = { bounds: { minX: -1, maxX: 1, minZ: -1, maxZ: 1 }, ceiling: 2.6 };
  spectator.follow(target, options);
  view.state.mode = 2;
  spectator.follow(target, options);
  assert.deepEqual(frames, [[2, { x: 9, y: 2.6, z: 0 }], [0.2, { x: 0.88, y: 2.6, z: 0 }]]);
  assert.deepEqual([view.state.yaw, view.state.pitch], [0.2, 0.1]);
});
test('fear grows with the phase and is calmer with reduced motion', () => {
  assert.equal(api.fearLevel('safe'), 0);
  assert.ok(api.fearLevel('waiting') < api.fearLevel('warning') && api.fearLevel('warning') < api.fearLevel('chase'));
  assert.deepEqual(api.fearPose(0, false), { tremor: 0, anxiousGaze: 0 });
  assert.equal(api.fearPose(1, true).tremor, 0);
});
test('game states are applied in order, and a new host counts from its own start', () => {
  const messages = [], applied = [];
  const host = api.createStateChannel((message) => messages.push(message));
  for (const state of ['a', 'b', null]) host.publish(state);
  const guest = api.createStateChannel(() => {});
  const apply = (state) => { applied.push(state); };
  assert.equal(guest.accept(messages[1], 'h1', apply), true);
  assert.equal(guest.accept(messages[0], 'h1', apply), false, 'late');
  assert.equal(guest.accept(messages[1], 'h1', apply), false, 'twice');
  assert.equal(guest.accept(messages[2], 'h1', () => false), false, 'refused');
  assert.equal(guest.accept(messages[2], 'h1', apply), true, 'a refused state does not use up its number');
  assert.equal(guest.accept(messages[0], 'h2', apply), true);
  assert.equal(guest.accept({ seq: 'x', s: 1 }, 'h2', apply), false);
  assert.deepEqual(applied, ['b', null, 'a']);
  assert.equal(guest.host(), 'h2');
});
test('item slots are used by a press, and a long touch discards without using the next item', (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const old = globalThis.document;
  const node = () => ({
    children: [], listeners: {}, dataset: {}, style: { setProperty() {} }, textContent: '',
    append(...nodes) { this.children.push(...nodes); }, setAttribute(name, value) { this[name] = value; },
    removeAttribute(name) { delete this[name]; }, addEventListener(type, run) { this.listeners[type] = run; }
  });
  globalThis.document = { createElement: node };
  try {
    const calls = [];
    const bag = api.createInventorySlots({ container: node(), emptyLabel: 'empty', onUse: (i) => calls.push(['use', i]), onDiscard: (i) => calls.push(['discard', i]) });
    const [first, second] = bag.nodes;
    bag.set(0, { id: 'herb', label: 'Herb' });
    bag.set(1, null);
    assert.equal(first.disabled, false);
    assert.equal(first['aria-label'], 'Herb');
    assert.equal(second.disabled, true);
    assert.equal(second['aria-label'], 'empty');
    const touch = { pointerType: 'touch', stopPropagation() {} };
    first.listeners.pointerdown(touch); first.listeners.pointerup(); first.listeners.click();
    first.listeners.pointerdown(touch); context.mock.timers.tick(800); first.listeners.pointerup(); first.listeners.click();
    first.listeners.pointerdown(touch); first.listeners.click();
    assert.deepEqual(calls, [['use', 0], ['discard', 0], ['use', 0]]);
  } finally { globalThis.document = old; }
});
test('number keys press a slot only while the game accepts them', () => {
  let guard, enabled = true, dialog = false;
  const pressed = [];
  api.registerSlotKeys({
    hooks: { guard: (name, run) => { guard = run; } }, enabled: () => enabled, press: (i) => pressed.push(i),
    app: { modal: { isOpen: () => false }, menu: { state: { open: false } }, dialog: { isDialogOpen: () => dialog } }
  });
  const key = (code, more) => guard({ code, target: {}, preventDefault() {}, ...more });
  assert.equal(key('Digit3'), false);
  assert.equal(key('Digit6'), true);
  assert.equal(key('KeyA'), true);
  assert.equal(key('Digit1', { ctrlKey: true }), true);
  dialog = true; assert.equal(key('Digit1'), true); dialog = false;
  enabled = false; assert.equal(key('Digit1'), true);
  assert.deepEqual(pressed, [2]);
});
