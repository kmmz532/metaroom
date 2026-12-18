// Use room numbers, not world Z, because the hotel turns in two dimensions.
// Preserve the caller's activity/explicit-follow order within a room.
export function chooseHotelFriend(people, living, roomAt) {
  let best = null;
  let bestRoom = -Infinity;
  for (const person of people) {
    if (!living.has(person.id)) continue;
    const room = roomAt(person.position);
    if (!Number.isFinite(room) || room <= bestRoom) continue;
    best = person;
    bestRoom = room;
  }
  return best;
}
