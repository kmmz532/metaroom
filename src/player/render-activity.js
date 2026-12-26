// 動いている間だけ描画を続け、次の動きの時刻に描画を再開する（オンデマンド描画への申告）
const WAKE_TOLERANCE = 24; // 予約し直さない時刻のずれ（ミリ秒）

export function createRenderActivity(app, { now = () => performance.now() } = {}) {
  const held = new Map(); // 理由 → 解除する関数
  const wakes = new Map(); // 理由 → { at, cancel }
  return {
    hold(reason, active) {
      if (active && !held.has(reason)) {
        const release = app.keepRendering?.(reason);
        if (release) held.set(reason, release);
      } else if (!active) {
        held.get(reason)?.();
        held.delete(reason);
      }
    },
    // delay ミリ秒後に描画する。null なら予約を取り消す
    wakeIn(reason, delay) {
      const current = wakes.get(reason);
      const at = delay === null ? null : now() + delay;
      if (at !== null && current && Math.abs(at - current.at) <= WAKE_TOLERANCE) return;
      current?.cancel();
      wakes.delete(reason);
      const cancel = at === null ? null : app.scheduleAt?.(at, reason);
      if (cancel) wakes.set(reason, { at, cancel });
    },
    stop() {
      for (const { cancel } of wakes.values()) cancel();
      for (const release of held.values()) release();
      wakes.clear();
      held.clear();
    }
  };
}
