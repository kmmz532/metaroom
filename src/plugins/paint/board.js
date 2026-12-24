// 全員で描く板の規則。絵を画像ではなく描いた操作の並びで持つため、同時に描いても両方が残る。
import { EntityObject } from '../../world/entity/entity-object.js';

export const MAX_POINTS = 700; // 1つの操作の点の数。これより長い線は分ける（continued）
const MAX_OPERATIONS = 1000;
const MAX_LENGTH = 200000; // 点のデータの合計文字数
const RANGE = 4095;

// 点は板の幅と高さに対する割合（0〜1）で持つ。12ビットずつ、1点が Base64 の4文字になる
export function encodePoints(points) {
  const bytes = [];
  for (const point of points) {
    const [x, y] = point.map((v) => Math.round(Math.max(0, Math.min(1, v)) * RANGE));
    bytes.push(x >> 4, ((x & 15) << 4) | (y >> 8), y & 255);
  }
  return btoa(String.fromCharCode(...bytes));
}
export function decodePoints(data) {
  const bytes = atob(data);
  const at = (i) => bytes.charCodeAt(i);
  return Array.from({ length: bytes.length / 3 }, (_, i) => [
    ((at(i * 3) << 4) | (at(i * 3 + 1) >> 4)) / RANGE, (((at(i * 3 + 1) & 15) << 8) | at(i * 3 + 2)) / RANGE
  ]);
}

// kind: stroke（線）・clear（全消去）・reset（最初の絵に戻す）
export function validOperation(op) {
  if (op?.kind === 'clear' || op?.kind === 'reset') return true;
  return op?.kind === 'stroke' && /^#[0-9a-f]{6}$/i.test(op.color) && Number.isInteger(op.width) && op.width >= 1 && op.width <= 64 &&
    typeof op.continued === 'boolean' && typeof op.points === 'string' && op.points.length <= MAX_POINTS * 4 && /^(?:[A-Za-z0-9+/]{4})+$/.test(op.points);
}
const fits = (operations) => operations.length <= MAX_OPERATIONS &&
  operations.reduce((sum, op) => sum + (op.points?.length ?? 0), 0) <= MAX_LENGTH;
export const validOperations = (value) => Array.isArray(value) && value.every(validOperation) && fits(value);

export class PaintBoard extends EntityObject {
  static state = { operations: [] };
  static actions = { add: { accepts: validOperation, reach: Infinity }, undo: { reach: Infinity } };

  add(player, { kind, color, width, points, continued }) {
    const op = { by: player.id, kind, ...(kind === 'stroke' && { color, width, points, continued }) };
    let operations = [...this.state.operations, op];
    // いっぱいになったら、最後の全消去より前を捨てる
    if (!fits(operations)) operations = operations.slice(Math.max(0, operations.findLastIndex(({ kind }) => kind !== 'stroke')));
    if (!fits(operations)) return this.refuse('paint.full');
    this.state.operations = operations;
  }
  // 自分が最後に描いたものだけを取り消す
  undo(player) {
    const { operations } = this.state;
    for (let more = true; more; ) {
      const index = operations.findLastIndex(({ by }) => by === player.id);
      if (index < 0) return;
      more = operations[index].continued === true;
      operations.splice(index, 1);
    }
  }
}
