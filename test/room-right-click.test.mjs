import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindRoomRightClick } from '../src/player/player-input.js';

test('right click opening a modal consumes the following contextmenu', () => {
  const handlers = new Map();
  const target = { addEventListener: (name, fn) => handlers.set(name, fn) };
  let modal = false, calls = 0;
  bindRoomRightClick(target, { isRoomClick: e => e.room, canInteract: () => !modal, interact: () => { calls++; modal = true; } });
  const fire = (name, room, button = 2) => {
    let prevented = false;
    handlers.get(name)({ room, button, preventDefault: () => { prevented = true; } });
    return prevented;
  };
  assert.equal(fire('pointerdown', true), true);
  assert.equal(calls, 1);
  assert.equal(fire('contextmenu', false), true);
  assert.equal(fire('pointerdown', false), false);
  assert.equal(fire('contextmenu', false), false);
  assert.equal(fire('pointerdown', true), true);
  assert.equal(calls, 1);
});
