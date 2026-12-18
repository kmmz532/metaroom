// First point is absolute; subsequent points are signed centimetre deltas.
// Base64 keeps the existing JSON shared-state transport compatible.
export function encodePoints(points) {
  const bytes = new Uint8Array(points.length * 6);
  const view = new DataView(bytes.buffer);
  const previous = [0, 0, 0];
  for (let i = 0; i < points.length; i++) {
    for (let axis = 0; axis < 3; axis++) {
      const value = Math.round(points[i][axis] * 100);
      const delta = value - previous[axis];
      if (!Number.isInteger(delta) || delta < -32768 || delta > 32767) throw new RangeError('Point outside codec range');
      view.setInt16(i * 6 + axis * 2, delta, true);
      previous[axis] = value;
    }
  }
  return btoa(String.fromCharCode(...bytes));
}

export function decodePoints(encoded) {
  if (typeof encoded !== 'string' || encoded.length > 2048) throw new RangeError('Invalid point payload');
  const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  if (bytes.length % 6 || bytes.length > 1536) throw new RangeError('Invalid point count');
  const view = new DataView(bytes.buffer);
  const previous = [0, 0, 0];
  return Array.from({ length: bytes.length / 6 }, (_, i) => previous.map((value, axis) => {
    previous[axis] = value + view.getInt16(i * 6 + axis * 2, true);
    return previous[axis] / 100;
  }));
}
