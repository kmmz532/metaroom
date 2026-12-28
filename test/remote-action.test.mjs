import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanAction, cleanEmoteParams, cleanPose, isValidPosition } from '../src/multiplayer/remote-action.js';

test('通信形式で送れる範囲の位置は受け付ける', () => {
  assert.equal(isValidPosition([0, 6, -25, 1]), true);
  assert.equal(isValidPosition([2049, 0, 0, 0]), false);
  assert.equal(isValidPosition([0, 0, 0, Number.NaN]), false);
  assert.equal(isValidPosition([0, 0, 0]), false);
  assert.equal(isValidPosition([5, 0, 0, 0], { x: 4, yMin: 0, yMax: 3, z: 4 }), false);
});

test('姿勢は割合の範囲に収め、形式が違えば受け付けない', () => {
  assert.deepEqual(cleanPose([2, -1, 0, 0, 0, 0, 0, 20000]), [1, 0, 0, 0, 0, 0, 0, 10000]);
  assert.equal(cleanPose([0, 0]), null);
  assert.equal(cleanPose(null), null);
});

test('動作の想定外の値を、既定値か範囲内の値にする', () => {
  assert.equal(cleanAction(null), null);
  const action = cleanAction(
    {
      id: 'unknown',
      t: 99,
      blend: 'x',
      look: [9, Number.NaN],
      cloth: [1, 99],
      hidden: [2, -1, 300],
      face: { smile: 3, bad: 'x' },
      hands: { left: [2, -1, 9], right: [0, 0] }
    },
    { isSharedEmote: (id) => id === 'wave' }
  );
  assert.equal(action.id, null);
  assert.equal(action.t, 10);
  assert.equal(action.blend, 0);
  assert.equal(action.blink, true);
  assert.deepEqual(action.look, [1.3, 0]);
  assert.deepEqual(action.cloth, [1, 0]);
  assert.deepEqual(action.hidden, [2]);
  assert.deepEqual(action.face, { smile: 1 });
  assert.deepEqual(action.hands, { left: [1, 0, 0.5] });
  assert.equal(action.params, null);
  assert.equal(cleanAction({ id: 'wave' }, { isSharedEmote: (id) => id === 'wave' }).id, 'wave');
});

test('動作に渡す値は、桁を丸めて範囲に収める', () => {
  const params = cleanEmoteParams({ low: 2, position: [1.23456, 0, -99], target: [1], facing: [9, 0] });
  assert.equal(params.low, 1);
  assert.deepEqual(params.position, [1.235, 0, -32]);
  assert.equal(params.target, undefined);
  assert.deepEqual(params.facing, [3.142, 0]);
});

test('positions far from the origin are accepted, and bounds can narrow them',()=>{
 const p=[140.123,0,-612.345,0],bounds={x:32,yMin:-32,yMax:32,z:32};
 assert.equal(isValidPosition(p),true);assert.equal(isValidPosition(p,bounds),false);assert.equal(isValidPosition([2049,0,0,0]),false);
 assert.deepEqual(cleanAction({params:{position:p.slice(0,3)}},{positionLimit:2048}).params.position,p.slice(0,3));
 assert.deepEqual(cleanEmoteParams({position:p.slice(0,3)}).position,[32,0,-32]);
});
