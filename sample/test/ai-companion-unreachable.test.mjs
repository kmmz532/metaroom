import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBody } from '../plugins/ai-companion/body.js';

test('an unreachable goal is not searched for again every frame, but a new goal is searched for at once', () => {
  const body = createBody({ id: 'test', scene: new THREE.Scene(), player: { group: new THREE.Group() }, renderer: null, models: [], onStep() {} });
  const boxes = [{ minX: 1, maxX: 1.4, minZ: -6, maxZ: 6 }];
  const world = { boxes: () => boxes, bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 } };
  // 経路の探索は、調べるマスごとに行き先の座標を読む
  let reads = 0;
  const goal = (x) => ({ get x() { reads++; return x; }, z: 0 });
  const far = goal(4);
  const friend = { position: new THREE.Vector3(-3, 0, 0), yaw: 0 };
  const frame = (to, place = false) => {
    reads = 0;
    body.update(1 / 60, { friend, goal: to, reach: 0.4, place }, world);
    return reads;
  };
  const search = frame(far, true);
  assert.ok(search > 500, String(search));
  let repeated = 0;
  for (let i = 0; i < 20; i++) repeated += frame(far);
  assert.ok(repeated < search, `${repeated} reads after a search of ${search}`);
  assert.equal(body.record.blocked, true);
  let later = 0;
  for (let i = 0; i < 20; i++) later = Math.max(later, frame(far));
  assert.ok(later > 500, 'the search is retried after a while');
  frame(goal(-1));
  assert.equal(body.record.blocked, false);
  body.dispose();
});
