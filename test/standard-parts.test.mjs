import assert from 'node:assert/strict';
import test from 'node:test';
import { Door } from '../src/plugins/objects/door.js';
import { Keypad } from '../src/plugins/objects/keypad.js';
import { EntityWorld } from '../src/world/index.js';

function setup(objects) {
  const world = new EntityWorld();
  for (const [id, [object, options]] of Object.entries(objects)) world.add(id, object, options);
  world.join('p', { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: {} });
  const act = (id, name, value) => world.perform('p', { id, name, value });
  return { world, act };
}

test('番号盤が受け付けるまで扉は開かず、理由を返す', () => {
  const pad = new Keypad({ code: '42' });
  const door = new Door({ locked: (world) => (world.object('pad').state.accepted ? null : '番号を入れてください') });
  const { act } = setup({ pad: [pad], door: [door] });
  assert.deepEqual(act('door', 'toggle'), { ok: false, reason: '番号を入れてください' });
  act('pad', 'press', '4');
  act('pad', 'press', '4');
  assert.deepEqual({ ...pad.state }, { input: [], accepted: false, mistakes: 1 });
  act('pad', 'press', '4');
  act('pad', 'press', '2');
  assert.equal(pad.state.accepted, true);
  assert.equal(act('door', 'toggle').ok, true);
  assert.equal(door.state.open, true);
  assert.equal(door.colliderMode, 'none');
});

test('閉じた扉の当たり判定は、向きに合う', () => {
  const [front, side] = [new Door({ width: 1.6 }), new Door({ width: 1.6 })];
  setup({ front: [front], side: [side, { yaw: Math.PI / 2 }] });
  const size = (door) => door.colliderSpec.size.map((value) => +value.toFixed(3));
  assert.deepEqual([size(front), size(side)], [[1.6, 0.2], [0.2, 1.6]]);
});

test('番号以外のキーを並べられ、書き間違いは理由を示す', () => {
  const pad = new Keypad({ code: ['月', '日'], keys: [['日', '月'], ['clear']] });
  const { act } = setup({ pad: [pad] });
  act('pad', 'press', '日');
  act('pad', 'clear');
  act('pad', 'press', '月');
  act('pad', 'press', '日');
  assert.equal(pad.state.accepted, true);
  assert.throws(() => new Keypad({ code: '1A' }), /A が keys にありません/);
  assert.throws(() => new Door({ locked: true }), /関数/);
});
