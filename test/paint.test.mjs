import assert from 'node:assert/strict';
import test from 'node:test';
import { decodePoints, encodePoints, PaintBoard, validOperations } from '../src/plugins/paint/board.js';
import { createPainter } from '../src/plugins/paint/painter.js';
import { createRoom, createScreen } from './support/entity-room.mjs';

const stroke = (color, points = [[0, 0], [1, 1]], continued = false) => ({ kind: 'stroke', color, width: 4, points: encodePoints(points), continued });
const colors = (one) => one.state('board').operations.map((op) => op.color ?? op.kind);
const room = (options) => createRoom((place) => place('board', new PaintBoard()), options);

test('点は1点4文字で、板の大きさの 1/4095 の精度で元に戻る', () => {
  const points = [[0, 1], [0.123, 0.987], [0.5, 0.25]];
  const data = encodePoints(points);
  assert.equal(data.length, 12);
  decodePoints(data).forEach((p, i) => { p.forEach((v, axis) => { assert.ok(Math.abs(v - points[i][axis]) < 1 / 8000); }); });
});

test('同時に描いた線は両方残り、元に戻すと自分の最後の線だけが消える', () => {
  const { host, screens: { a, b }, run, join } = room({ guests: ['a', 'b'] });
  a.service.perform('board', 'add', stroke('#aaaaaa'));
  b.service.perform('board', 'add', stroke('#bbbbbb'));
  a.service.perform('board', 'add', stroke('#aaaaa1'));
  a.service.perform('board', 'add', stroke('#aaaaa1', [[0, 0]], true));
  run(30);
  a.service.perform('board', 'undo');
  run(30);
  const late = join('late');
  run(30);
  for (const one of [host, a, b, late]) assert.deepEqual(colors(one).sort(), ['#aaaaaa', '#bbbbbb']);
  b.service.perform('board', 'add', { kind: 'clear' });
  run(30);
  assert.equal(colors(host).at(-1), 'clear');
});

test('いっぱいになったら全消去より前を捨て、それでも入らなければ断る', () => {
  const one = createScreen((place) => place('board', new PaintBoard()));
  const add = (op) => { one.service.perform('board', 'add', op); one.tick(); };
  for (let i = 0; i < 1000; i++) add(stroke('#111111'));
  add(stroke('#222222'));
  assert.deepEqual(one.notices, ['paint.full']);
  assert.equal(colors(one).length, 1000);
  add({ kind: 'clear' });
  add(stroke('#333333'));
  assert.deepEqual(colors(one), ['clear', '#333333']);
});

test('不正な操作は受け付けず、保存した絵から始められる', async () => {
  const saved = [{ by: 'x', ...stroke('#123456') }];
  assert.equal(validOperations(saved), true);
  for (const bad of [null, [{ kind: 'image' }], [stroke('red')], [{ ...stroke('#111111'), points: 'x' }]]) assert.equal(validOperations(bad), false);
  const one = createScreen((place) => place('board', new PaintBoard(), { state: { operations: saved } }));
  assert.deepEqual(colors(one), ['#123456']);
  const result = one.service.perform('board', 'add', { kind: 'stroke' });
  one.tick();
  assert.equal((await result).ok, false);
});

test('板は最初の絵に続けて描いた順に描き直し、全消去より前は省く', () => {
  const calls = [];
  const ctx = {
    getImageData: () => 'initial', putImageData: (image) => calls.push(image), fillRect: () => calls.push('clear'),
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() { calls.push(this.strokeStyle); }
  };
  const texture = { image: { width: 100, height: 50, getContext: () => ctx } };
  let operations = [stroke('#111111'), stroke('#222222')];
  const painter = createPainter({ texture, t: (key) => key, operations: () => operations });
  painter.redraw();
  assert.deepEqual(calls.splice(0), ['initial', '#111111', '#222222']);
  operations = [...operations, { kind: 'clear' }, stroke('#333333')];
  painter.redraw();
  assert.deepEqual(calls, ['initial', 'clear', '#333333']);
  assert.equal(texture.needsUpdate, true);
});
