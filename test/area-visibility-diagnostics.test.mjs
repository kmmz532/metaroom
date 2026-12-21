import assert from 'node:assert/strict';
import test from 'node:test';
import { measurePortalAreaCandidates } from '../src/world/area-visibility-diagnostics.js';

const area = (visible = false) => ({ group: { visible } });

test('Portal接続を深さ制限付きで探索し、実際の表示との差を返す', () => {
  let time = 10;
  const result = measurePortalAreaCandidates({
    areas: [
      ['room', area(true)],
      ['hall', area(false)],
      ['garden', area(true)],
      ['roof', area(false)],
      ['remote', area(true)]
    ],
    portals: [
      { areas: ['room', 'hall'] },
      { areas: ['hall', 'garden'] },
      { areas: ['garden', 'roof'] },
      { areas: ['missing', 'remote'] }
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
  const result = measurePortalAreaCandidates({
    areas: [['room', area()]],
    portals: [
      { areas: ['room', 'missing'] },
      { areas: ['room', 'room'] },
      { areas: ['room'] },
      null
    ],
    currentId: 'room',
    maxDepth: 3
  });
  assert.deepEqual(result.candidateIds, ['room']);
});

test('探索上限に達した場合は truncated を返す', () => {
  const result = measurePortalAreaCandidates({
    areas: [['a', area()], ['b', area()], ['c', area()]],
    portals: [{ areas: ['a', 'b'] }, { areas: ['b', 'c'] }],
    currentId: 'a',
    maxDepth: 5,
    maxAreas: 2
  });
  assert.deepEqual(result.candidateIds, ['a', 'b']);
  assert.equal(result.truncated, true);
});

test('現在地と移動先が未登録なら候補を作らない', () => {
  const result = measurePortalAreaCandidates({
    areas: [['room', area()]],
    portals: [],
    currentId: 'missing'
  });
  assert.deepEqual(result.candidateIds, []);
});
