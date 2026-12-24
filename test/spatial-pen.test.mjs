import assert from 'node:assert/strict';
import test from 'node:test';
import { decodePoints, encodePoints } from '../src/plugins/spatial-pen/codec.js';
import { MAX_STROKES, PenStroke, SpatialPen } from '../src/plugins/spatial-pen/pen.js';
import { createRoom, createScreen } from './support/entity-room.mjs';

const rest = { x: 0, y: 1, z: 0 };
const bounds = { minX: -20, maxX: 20, minZ: -20, maxZ: 20 };
function fill(place, one) {
  one.strokes = Array.from({ length: MAX_STROKES }, () => new PenStroke());
  one.strokes.forEach((stroke, i) => place(`stroke-${i}`, stroke));
  place('pen', new SpatialPen({ strokes: one.strokes, rest, bounds }), { position: rest });
  one.tip = { x: 0, y: 1.2, z: 0 };
  for (const name of ['grip', 'tip']) one.service.point(`pen.${name}`, () => one.tip);
  one.drawn = () => one.strokes.filter((stroke) => stroke.used).map((stroke) => stroke.points);
}
// ペン先を x 方向へ動かしながら進める
const drag = (one, run, ticks, step = 0.05) => { for (let i = 0; i < ticks; i++) { one.tip.x += step; run(1); } };

test('点列は1点8文字で、1cm の精度で元に戻る', () => {
  const points = [[-12.34, 1.5, -42.01], [-12.31, 1.52, -42.05], [3, 0, 7.77]];
  const data = encodePoints(points);
  assert.equal(data.length, 24);
  assert.deepEqual(decodePoints(data), points);
  assert.throws(() => encodePoints([[400, 0, 0]]), RangeError);
});

test('描いた線は全員で一致し、途中参加者にも届き、離れた人のペンは置き場所へ戻る', () => {
  const { host, screens: { a, b }, run, join, leave } = createRoom(fill, { guests: ['a', 'b'] });
  a.service.perform('pen', 'pickUp');
  b.service.perform('pen', 'pickUp');
  run(20);
  assert.deepEqual(b.notices, ['object.held']);
  a.service.perform('pen', 'draw', true);
  drag(a, run, 30);
  assert.ok(a.drawn()[0].length > 25, '自分の線は待たずに見える');
  a.service.perform('pen', 'draw', false);
  run(20);
  const late = join('late');
  run(20);
  assert.equal(host.drawn().length, 1);
  for (const one of [a, b, late]) assert.deepEqual(one.drawn(), host.drawn());
  leave('a');
  run(20);
  for (const one of [host, b]) {
    assert.equal(one.state('pen').heldBy, null);
    assert.deepEqual({ ...one.service.get('pen').position }, rest);
    assert.equal(one.drawn().length, 1, '線は残る');
  }
});

test('消しゴムは近くの点だけを除いて線を分け、元に戻すと最後の線を消す', () => {
  const one = createScreen(fill);
  const run = (ticks) => { for (let i = 0; i < ticks; i++) one.tick(); };
  const act = (name, value) => { one.service.perform('pen', name, value); run(1); };
  act('pickUp');
  act('draw', true);
  drag(one, run, 60);
  act('draw', false);
  assert.equal(one.drawn().length, 1);
  one.tip.x = 1.5;
  act('setErasing', true);
  act('draw', true);
  act('draw', false);
  const [left, right] = one.drawn();
  assert.ok(left.at(-1)[0] <= 1.15 && right[0][0] >= 1.85, `${left.at(-1)} ${right[0]}`);
  act('undo');
  assert.deepEqual(one.drawn(), [left]);
});

test('線の数が上限に達したら、いちばん古い線から消える', () => {
  const one = createScreen(fill);
  const run = (ticks) => { for (let i = 0; i < ticks; i++) one.tick(); };
  one.service.perform('pen', 'pickUp');
  run(1);
  for (let i = 0; i < MAX_STROKES + 1; i++) {
    one.tip = { x: 0, y: 1, z: i * 0.1 };
    one.service.perform('pen', 'draw', true);
    drag(one, run, 5);
  }
  assert.equal(one.drawn().length, MAX_STROKES);
  assert.ok(one.drawn().every(([first]) => first[2] > 0));
});

test('描いている間の通信量は、描き終わった線の量に左右されない', (t) => {
  const { host, screens: { a }, run, stats } = createRoom(fill);
  a.service.perform('pen', 'pickUp');
  run(10);
  const measure = () => {
    a.service.perform('pen', 'draw', true);
    stats.bytes = 0;
    a.tip.x = -5;
    drag(a, run, 60);
    a.service.perform('pen', 'draw', false);
    run(10);
    return stats.bytes / 2 / 1024;
  };
  const first = measure();
  for (let i = 0; i < 20; i++) measure();
  const last = measure();
  t.diagnostic(`1人が描く間 ${first.toFixed(1)} KB/s、21本描いた後 ${last.toFixed(1)} KB/s`);
  assert.equal(host.drawn().length, 22);
  assert.ok(last < first * 1.2, `${first} ${last}`);
});
