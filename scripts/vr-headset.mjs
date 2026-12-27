// 模擬のVR機器。ページの中で実行する。画面を左右に分けて両目の分を描かせ、
// 頭とコントローラーの位置・向き・ボタンを globalThis.vrHeadset から変えられる。
// 実際の機器での見え方と操作感は確かめられない
export function connectHeadset() {
  const { renderer } = globalThis.metaroomSample ?? globalThis.nightHotel.app;
  const PIXELS = [800, 400];
  const near = 0.1, far = 100;
  const projectionMatrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -(far + near) / (far - near), -1, 0, 0, (-2 * far * near) / (far - near), 0]; // 縦横 90°
  // yaw（左が正）・pitch（上が正）の向きと位置から、行列（列優先）を作る
  const matrixOf = ({ position: [x, y, z], yaw = 0, pitch = 0 }) => {
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
    return [cy, 0, -sy, 0, sy * sp, cp, cy * sp, 0, sy * cp, -sp, cy * cp, 0, x, y, z, 1];
  };
  const headset = (globalThis.vrHeadset = {
    session: null,
    head: { position: [0, 1.6, 0], yaw: 0, pitch: 0 }, // 床から 1.6 m
    hands: {},
    // 片手のコントローラーをつなぐ
    connect(side, pose) {
      const hand = { pose, axes: [0, 0, 0, 0], buttons: Array.from({ length: 6 }, () => ({ pressed: false, value: 0 })) };
      hand.source = { handedness: side, targetRayMode: 'tracked-pointer', targetRaySpace: hand, gripSpace: hand, profiles: ['generic-trigger-squeeze-thumbstick'], gamepad: hand };
      headset.hands[side] = hand;
    },
    press(side, index, pressed) { headset.hands[side].buttons[index] = { pressed, value: Number(pressed) }; }
  });
  globalThis.XRWebGLLayer = class {
    framebuffer = null;
    framebufferWidth = PIXELS[0];
    framebufferHeight = PIXELS[1];
    getViewport = ({ eye }) => ({ x: eye === 'left' ? 0 : PIXELS[0] / 2, y: 0, width: PIXELS[0] / 2, height: PIXELS[1] });
  };
  class Session extends EventTarget {
    renderState = {};
    enabledFeatures = [];
    #timers = new Map();
    #next = 0;
    delivered = 0;
    get inputSources() { return Object.values(headset.hands).map(({ source }) => source); }
    updateRenderState(state) { Object.assign(this.renderState, state); }
    requestReferenceSpace = async () => ({});
    requestAnimationFrame(callback) {
      const id = ++this.#next;
      this.#timers.set(id, setTimeout(() => {
        this.#timers.delete(id);
        this.delivered++;
        const views = ['left', 'right'].map((eye) => ({ eye, projectionMatrix, transform: { matrix: matrixOf(headset.head) } }));
        const getPose = (space) => (space?.pose ? { transform: { matrix: matrixOf(space.pose) } } : null);
        callback(performance.now(), { session: this, getViewerPose: () => ({ views }), getPose });
      }, 14));
      return id;
    }
    cancelAnimationFrame(id) {
      clearTimeout(this.#timers.get(id));
      this.#timers.delete(id);
    }
    async end() {
      for (const timer of this.#timers.values()) clearTimeout(timer);
      this.#timers.clear();
      headset.session = null;
      this.dispatchEvent(Object.assign(new Event('end'), { session: this }));
      for (const callback of held.splice(0)) native(callback);
    }
  }
  // 実際の機器と同じく、VR の表示中は、ページの requestAnimationFrame を呼ばない
  const native = globalThis.requestAnimationFrame.bind(globalThis);
  const held = [];
  globalThis.requestAnimationFrame = (callback) => (headset.session ? held.push(callback) : native(callback));
  const xr = { isSessionSupported: async () => true, requestSession: async () => (headset.session = new Session()) };
  Object.defineProperty(navigator, 'xr', { configurable: true, value: xr });
  renderer.getContext().makeXRCompatible = async () => {};
}
