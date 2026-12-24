// Owns the renderer's Animation Loop lifecycle. A wake installs one loop;
// after each frame the host decides whether another frame is still required.
export function createRenderLoop({ setAnimationLoop, onFrame, shouldContinue = () => false } = {}) {
  if (typeof setAnimationLoop !== 'function') throw new TypeError('setAnimationLoop must be a function');
  if (typeof onFrame !== 'function') throw new TypeError('onFrame must be a function');
  if (typeof shouldContinue !== 'function') throw new TypeError('shouldContinue must be a function');

  let started = false;
  let installed = false;

  function sleep() {
    if (!installed) return false;
    installed = false;
    setAnimationLoop(null);
    return true;
  }

  function wake() {
    if (!started || installed) return false;
    installed = true;
    try {
      setAnimationLoop(frame);
    } catch (error) {
      installed = false;
      throw error;
    }
    return true;
  }

  function frame(time, xrFrame) {
    if (!started || !installed) return;
    onFrame(time, xrFrame);
    // onFrame may explicitly stop or sleep the loop (for example, when the
    // document becomes hidden). Do not make a second lifecycle decision then.
    if (!started || !installed) return;
    if (!shouldContinue()) sleep();
  }

  return {
    start() {
      if (started) {
        // 既に開始済みでも、寝ている間にもう一度 start() されたら起こす。
        // autoUpdate が先に始めた後で app.start() を呼ぶ最小HTMLが、
        // 寝たまま描画されず真っ暗になるのを防ぐ。
        wake();
        return false;
      }
      started = true;
      wake();
      return true;
    },
    wake,
    sleep,
    stop() {
      const wasStarted = started;
      started = false;
      sleep();
      return wasStarted;
    },
    get started() {
      return started;
    },
    get running() {
      return installed;
    }
  };
}
