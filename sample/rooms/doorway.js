// Shared doorway geometry for connected sample worlds.
export const DOOR_OPENING = { width: 1.48, height: 2.42 };

export function wallSpans(min, max, centre, width) {
  return [[min, centre - width / 2], [centre + width / 2, max]].filter(([a, b]) => b > a);
}
