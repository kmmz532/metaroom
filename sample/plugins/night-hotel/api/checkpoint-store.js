// Small shared store. Each game supplies its own key and allowed room numbers.
export function createCheckpointStore(key, rooms) {
  const allowed = [...rooms];
  function load(storage) {
    try {
      const data = JSON.parse(storage.getItem(key) || '{}');
      return Object.fromEntries(allowed.filter(room => Number.isInteger(data?.[room]) && data[room] >= 0 && data[room] <= 0xffffffff)
        .map(room => [room, data[room]]));
    } catch { return {}; }
  }
  function save(storage, room, seed) {
    if (!allowed.includes(room)) return false;
    try {
      storage.setItem(key, JSON.stringify({ ...load(storage), [room]: seed >>> 0 }));
      return true;
    } catch { return false; }
  }
  return { load, save };
}
