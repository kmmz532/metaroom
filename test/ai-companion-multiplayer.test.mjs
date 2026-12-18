import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseHotelFriend } from '../sample/plugins/night-hotel/companion-target.js';
import { packState, readState } from '../sample/plugins/ai-companion/net.js';

const host = { id: 'host', position: { x: 0, z: 0 } };
const guest = { id: 'guest', position: { x: -20, z: 5 } };
const living = new Set(['host', 'guest']);
const roomAt = position => position.x < -10 ? 12 : 11;

test('hotel prioritizes a living guest ahead of the host even on a turning corridor', () => {
  assert.equal(chooseHotelFriend([host, guest], living, roomAt), guest);
  assert.equal(chooseHotelFriend([guest, host], new Set(['host']), roomAt), host);
  assert.equal(chooseHotelFriend([host, guest], new Set(), roomAt), null);
});

test('same-room ordering is stable and positions outside active rooms are ignored', () => {
  assert.equal(chooseHotelFriend([guest, host], living, () => 11), guest);
  assert.equal(chooseHotelFriend([host, guest], living, p => p === host.position ? undefined : 12), guest);
});

test('companion gaze is synchronized and invalid network angles are bounded', () => {
  const record = { position: { x: 0, y: 0, z: 0 }, heading: 0, action: { look: [0.4, -0.2], area: 'garden' } };
  const raw = packState(record, { avatar: '', crouch: 0, count: 0 });
  assert.deepEqual(readState(raw).action.look, [0.4, -0.2]);
  assert.deepEqual(readState({ ...raw, l: [100, 'bad'] }).action.look, [1.3, 0]);
  assert.deepEqual(readState({ ...raw, l: undefined }).action.look, [0, 0]);
});
