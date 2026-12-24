// 線の点列を短い文字列で持つ。最初の点は絶対位置、以後は直前の点からの差（いずれも cm の整数）。
// 1点は6バイトで、Base64 のちょうど8文字になるため、点の追加は文字列の連結で済む
const BYTES = 6;

// p, previous: [x, y, z]（m）
export function encodePoint(p, previous = [0, 0, 0]) {
  const view = new DataView(new ArrayBuffer(BYTES));
  for (let axis = 0; axis < 3; axis++) {
    const delta = Math.round(p[axis] * 100) - Math.round(previous[axis] * 100);
    if (!Number.isInteger(delta) || delta < -32768 || delta > 32767) throw new RangeError('Point outside codec range');
    view.setInt16(axis * 2, delta, true);
  }
  return btoa(String.fromCharCode(...new Uint8Array(view.buffer)));
}

export const encodePoints = (points) => points.map((p, i) => encodePoint(p, points[i - 1])).join('');

export function decodePoints(data) {
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const previous = [0, 0, 0];
  return Array.from({ length: bytes.length / BYTES }, (_, i) => previous.map((value, axis) => {
    previous[axis] = value + view.getInt16(i * BYTES + axis * 2, true);
    return previous[axis] / 100;
  }));
}
