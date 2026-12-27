// VR の表示中は、ページの requestAnimationFrame が呼ばれない機器がある。
// その間はヘッドセットのフレームで呼び、画面の部品（長押しの表示など）が止まらないようにする
export function createPageFrames(target = globalThis) {
  let native = null;
  let next = 1e9; // ブラウザーの番号と重ならない範囲から始める
  let queue = new Map();
  let running = new Map();
  return {
    start() {
      if (native) return;
      native = { request: target.requestAnimationFrame, cancel: target.cancelAnimationFrame };
      target.requestAnimationFrame = (callback) => {
        queue.set(++next, callback);
        return next;
      };
      target.cancelAnimationFrame = (id) => {
        if (!queue.delete(id) && !running.delete(id)) native?.cancel.call(target, id);
      };
    },
    run(time) {
      running = queue;
      queue = new Map();
      for (const callback of running.values()) {
        try {
          callback(time);
        } catch (error) {
          console.error('An animation frame callback failed', error);
        }
      }
    },
    // 残った処理は、ブラウザーのフレームに戻す
    stop() {
      if (!native) return;
      const { request, cancel } = native;
      target.requestAnimationFrame = request;
      target.cancelAnimationFrame = cancel;
      native = null;
      const rest = queue;
      queue = new Map();
      for (const callback of rest.values()) request.call(target, callback);
    }
  };
}
