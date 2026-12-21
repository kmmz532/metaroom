import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanAction } from '../src/multiplayer/remote-action.js';
import { connectPlayer, playerOptions } from '../src/plugins/multiplayer/local-player.js';
import { createHooks } from '../src/plugins.js';
import { createCharacter } from '../src/player/character.js';

function fakePlayer() {
  const areas = { room: { group: { visible: true } }, hall: { group: { visible: false } } };
  const character = createCharacter();
  Object.assign(character.sitState, { blend: 1, seat: { floor: true } });
  Object.assign(character.movement.state, { crouchBlend: 0.1, deepCrouchBlend: 0.2, proneBlend: 0.3 });
  Object.assign(character.gait.state, { walk: 0.5, run: 0.6, sprint: 0.7, cycle: 7 });
  Object.assign(character.emote, { id: 'wave', t: 0.5, blend: 1 });
  return {
    avatar: { heightScale: 1 },
    character,
    trackedHands: { left: { targetWeight: 0 }, right: { targetWeight: 0 } },
    sharedLook: () => ({ yaw: 0.1, pitch: 0.2 }),
    isSharedEmote: (id) => id === 'wave',
    resolveEmote: () => null,
    applyPose() {},
    areas: { currentId: () => 'room', get: (id) => areas[id] ?? null }
  };
}

test('createPlayer の状態から、送る姿勢と動作を作る', () => {
  const options = playerOptions(fakePlayer());
  const { pose, action } = options.localState();
  assert.deepEqual(pose, [1, 0.1, 0.2, 0.3, 0.5, 0.6, 0.7, 7]);
  assert.equal(action.steps, 2);
  assert.equal(action.floor, true);
  assert.equal(action.avatarScale, 1);
  assert.deepEqual(action.look, [0.1, 0.2]);
  // 受け取る側の検証を通り、同じエモートになる
  assert.equal(cleanAction(action, options).id, 'wave');
  assert.equal(cleanAction({ avatarScale: 1.237 }, options).avatarScale, 1.237);
  assert.equal(cleanAction({ avatarScale: 99 }, options).avatarScale, 1.5);
  assert.equal(cleanAction({}, options).avatarScale, 1);
});

test('いるエリアを送り、表示していないエリアの参加者を隠し、座っている椅子を知らせる', () => {
  const hooks = createHooks();
  let updated = 0;
  connectPlayer({ hooks }, fakePlayer(), { update: (dt) => (updated += dt), isSeatOccupied: (seat) => seat === 'taken' });
  hooks.emit('player:update', 0.5);
  assert.equal(updated, 0.5);
  assert.deepEqual(hooks.applyFilters('multiplayer:action', { id: null }), { id: null, area: 'room' });
  const receive = (area) => hooks.applyFilters('multiplayer:receive-action', {}, { area }).area;
  assert.equal(receive('hall'), 'hall');
  assert.equal(receive('unknown'), null);
  const visible = (area) => hooks.check('multiplayer:remote-visible', { action: { area } });
  assert.deepEqual([visible('room'), visible('hall'), visible(null)], [true, false, true]);
  assert.equal(hooks.applyFilters('player:seat-occupied', false, 'taken'), true);
  assert.equal(hooks.applyFilters('player:seat-occupied', false, 'free'), false);
});

test('Remoteの補間・Presentation活動中だけ描画Leaseを保持し、停止・破棄で解放する', () => {
  const hooks = createHooks();
  const disposers = [];
  const active = new Set();
  const invalidations = [];
  let nextLease = 0;
  let interpolating = true;
  const context = {
    hooks,
    invalidate: () => invalidations.push('render'),
    keepRendering(reason) {
      const id = ++nextLease;
      active.add(id);
      assert.equal(reason, 'remote-presentation');
      return () => active.delete(id);
    },
    onDispose(fn) { disposers.push(fn); }
  };
  connectPlayer(context, fakePlayer(), {
    update: () => interpolating,
    isSeatOccupied: () => false
  });
  hooks.emit('multiplayer:state-received', 'remote');
  assert.deepEqual(invalidations, ['render']);
  hooks.emit('player:update', 1 / 60);
  hooks.emit('player:update', 1 / 60);
  assert.equal(active.size, 1);
  interpolating = false;
  hooks.emit('player:update', 1 / 60);
  assert.equal(active.size, 0);
  interpolating = true;
  hooks.emit('player:update', 1 / 60);
  assert.equal(active.size, 1);
  disposers.forEach((dispose) => dispose());
  assert.equal(active.size, 0);
});

test('manual arm control is sent and restored without a held item', () => {
  const hooks = createHooks();
  const player = fakePlayer();
  player.poseContext = () => ({ manualArm: true, heldRight: 1, heldAim: [0.3, -0.2, 0.1] });
  connectPlayer({ hooks }, player, { update() {}, isSeatOccupied: () => false });
  const sent = hooks.applyFilters('multiplayer:action', {});
  assert.equal(sent.manualArm, true);
  const received = hooks.applyFilters('multiplayer:receive-action', {}, sent);
  const pose = hooks.applyFilters('player:remote-pose-context', {}, received);
  assert.deepEqual(pose, { manualArm: true, heldRight: 1, heldAim: [0.3, -0.2, 0.1] });
  const invalid = hooks.applyFilters('multiplayer:receive-action', {}, { manualArm: 'true', heldAim: [0, 0, 0] });
  assert.equal(invalid.manualArm, undefined);
  player.poseContext = () => ({});
  assert.equal(hooks.applyFilters('multiplayer:action', {}).manualArm, undefined);
});
