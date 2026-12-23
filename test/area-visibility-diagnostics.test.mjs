import assert from 'node:assert/strict';
import test from 'node:test';
import { measurePortalRoomCandidates } from '../src/world/area-visibility-diagnostics.js';

const room = (visible = false) => ({ group: { visible } });

test('Portal接続を深さ制限付きで探索し、実際の表示との差を返す', () => {
  let time = 10;
  const result = measurePortalRoomCandidates({
    rooms: [
      ['room', room(true)],
      ['hall', room(false)],
      ['garden', room(true)],
      ['roof', room(false)],
      ['remote', room(true)]
    ],
    portals: [
      { rooms: ['room', 'hall'] },
      { rooms: ['hall', 'garden'] },
      { rooms: ['garden', 'roof'] },
      { rooms: ['missing', 'remote'] }
    ],
    currentId: 'room',
    nextId: 'hall',
    maxDepth: 2,
    now: () => (time += 0.25)
  });

  assert.deepEqual(result.candidateIds, ['room', 'hall', 'garden']);
  assert.deepEqual(result.visibleIds, ['room', 'garden', 'remote']);
  assert.deepEqual(result.candidateNotVisibleIds, ['hall']);
  assert.deepEqual(result.visibleOutsideCandidatesIds, ['remote']);
  assert.equal(result.candidateCount, 3);
  assert.equal(result.visibleCount, 3);
  assert.equal(result.portalCount, 4);
  assert.equal(result.truncated, false);
  assert.equal(result.searchMs, 0.25);
});

test('未登録Area・不正なPortal・同一Area接続を無視する', () => {
  const result = measurePortalRoomCandidates({
    rooms: [['room', room()]],
    portals: [
      { rooms: ['room', 'missing'] },
      { rooms: ['room', 'room'] },
      { rooms: ['room'] },
      null
    ],
    currentId: 'room',
    maxDepth: 3
  });
  assert.deepEqual(result.candidateIds, ['room']);
});

test('探索上限に達した場合は truncated を返す', () => {
  const result = measurePortalRoomCandidates({
    rooms: [['a', room()], ['b', room()], ['c', room()]],
    portals: [{ rooms: ['a', 'b'] }, { rooms: ['b', 'c'] }],
    currentId: 'a',
    maxDepth: 5,
    maxRooms: 2
  });
  assert.deepEqual(result.candidateIds, ['a', 'b']);
  assert.equal(result.truncated, true);
});

test('現在地と移動先が未登録なら候補を作らない', () => {
  const result = measurePortalRoomCandidates({
    rooms: [['room', room()]],
    portals: [],
    currentId: 'missing'
  });
  assert.deepEqual(result.candidateIds, []);
});
