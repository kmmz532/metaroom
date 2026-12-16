// WebXR の VR モード。カメラを rig（プレイヤーの足もと）の子にし、
// 頭の向きは XR が決め、移動と回転は rig を動かして行う。
// three の WebGLRenderer を受け取る。描画ループは renderer.setAnimationLoop で回すこと
import { readGamepad } from '../input/gamepad.js';

export async function isVrSupported(xr = globalThis.navigator?.xr) {
  try {
    return Boolean(await xr?.isSessionSupported?.('immersive-vr'));
  } catch {
    return false;
  }
}

export function createVr({ renderer, camera, rig, onChange, sessionInit = { optionalFeatures: ['local-floor'] } }) {
  renderer.xr.enabled = true;
  let session = null;
  const listeners = new Set(onChange ? [onChange] : []);
  const notify = (active) => {
    for (const listener of listeners) listener(active);
  };
  let parent = null;
  const saved = { position: camera.position.clone(), quaternion: camera.quaternion.clone() };
  function attach() {
    parent = camera.parent;
    saved.position.copy(camera.position);
    saved.quaternion.copy(camera.quaternion);
    rig.add(camera);
    camera.position.set(0, 0, 0);
    camera.quaternion.identity();
  }
  function detach() {
    if (parent) parent.add(camera);
    else rig.remove(camera);
    camera.position.copy(saved.position);
    camera.quaternion.copy(saved.quaternion);
  }
  async function enter() {
    if (session) return session;
    const next = await globalThis.navigator.xr.requestSession('immersive-vr', sessionInit);
    try {
      renderer.xr.setReferenceSpaceType?.('local-floor');
      await renderer.xr.setSession(next);
    } catch (error) {
      await next.end().catch(() => {});
      throw error;
    }
    session = next;
    attach();
    session.addEventListener('end', () => {
      session = null;
      detach();
      notify(false);
    });
    notify(true);
    return session;
  }
  // コントローラーのスティック。左を移動、右を回転に使う
  function controllers() {
    const result = { move: { x: 0, y: 0 }, look: { x: 0, y: 0 }, buttons: {} };
    for (const source of session?.inputSources ?? []) {
      if (!source.gamepad) continue;
      // xr-standard 配置はスティックが axes 2,3
      const { axes, buttons } = source.gamepad;
      const read = readGamepad({ axes: [axes[2] ?? 0, axes[3] ?? 0, 0, 0], buttons: [] });
      if (source.handedness === 'right') result.look = read.move;
      else result.move = read.move;
      // トリガー 0、グリップ 1、A/X 4、B/Y 5
      const side = source.handedness === 'right' ? 'right' : 'left';
      result.buttons[`${side}Trigger`] = Boolean(buttons[0]?.pressed);
      result.buttons[`${side}Grip`] = Boolean(buttons[1]?.pressed);
      result.buttons[`${side}Primary`] = Boolean(buttons[4]?.pressed);
      result.buttons[`${side}Secondary`] = Boolean(buttons[5]?.pressed);
    }
    return result;
  }
  return {
    enter,
    exit: () => session?.end(),
    isPresenting: () => Boolean(session),
    // VR に入ったとき（true）と終わったとき（false）に呼ぶ。取り消す関数を返す
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    controllers
  };
}

// VR に入るボタン。対応していないときは表示しない
export async function createVrButton(
  vr,
  { container = document.body, label = 'VR', exitLabel = 'VR終了', className = 'vr-button' } = {}
) {
  if (!(await isVrSupported())) return null;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.addEventListener('click', async () => {
    try {
      await (vr.isPresenting() ? vr.exit() : vr.enter());
    } catch (error) {
      console.warn('VR could not be started or ended', error);
    }
  });
  // ヘッドセットの側で終わったときも、表示を合わせる
  vr.onChange((active) => {
    button.textContent = active ? exitLabel : label;
  });
  container.append(button);
  return button;
}
