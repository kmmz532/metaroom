// Audible feedback for the timing quests. The exhibits only changed
// colour before, so stopping the orbit/wave/wheel at the judged
// moment was silent. The press click plays immediately for the
// visitor who pressed; clear/miss are derived from the shared
// clear/miss totals changing, so every nearby screen hears the
// result of a shared press exactly once, and a late joiner (whose
// first watch only records the totals) hears nothing retroactively.
export function createQuestSound(host, { at, nearby } = {}) {
  let seen = null;
  const play = (name, volume) => {
    if (nearby && !nearby()) return;
    host?.plugins?.get('audio')?.playSfx?.(name,
      { at, volume, shared: false });
  };
  return {
    press() { play('audio/switch', 0.55); },
    watch(clears, misses = 0) {
      if (seen) {
        if (clears > seen.clears) play('audio/success', 0.9);
        else if (misses > seen.misses) play('audio/error', 0.7);
      }
      seen = { clears, misses };
    }
  };
}
