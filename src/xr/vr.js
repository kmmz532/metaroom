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

export function createVr({
  renderer,
  camera,
  rig,
  onChange = () => {},
  sessionInit = { optionalFeatures: ['local-floor'] }
}) {
  renderer.xr.enabled = true;
  let session = null;
  let parent = null;
  const saved = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov, zoom: camera.zoom };
  function attach() {
    parent = camera.parent;
    saved.position.copy(camera.position);
    saved.quaternion.copy(camera.quaternion);
    saved.fov = camera.fov;
    saved.zoom = camera.zoom;
    rig.add(camera);
    camera.position.set(0, 0, 0);
    camera.quaternion.identity();
  }
  function detach() {
    if (parent) parent.add(camera);
    else rig.remove(camera);
    camera.position.copy(saved.position);
    camera.quaternion.copy(saved.quaternion);
    // three.js は VR の間、カメラの画角と投影をヘッドセットのものに書き換える
    camera.fov = saved.fov;
    camera.zoom = saved.zoom;
    camera.updateProjectionMatrix();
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
      onChange(false);
    });
    onChange(true);
    return session;
  }
  // 両目のカメラは親を持たず、three.js が位置を直接決める。描画中に getWorldPosition などで計算し直すと、
  // rig の位置が失われ、以降の物が原点から見た絵になるため、計算し直さないようにする。
  // カメラは最初のフレームで揃うため、毎フレーム描画の前に呼ぶ
  function holdEyes() {
    const eyes = renderer.xr.getCamera?.();
    for (const eye of eyes ? [eyes, ...eyes.cameras] : []) eye.matrixWorldAutoUpdate = false;
  }
  // コントローラーの位置と向き（rig 基準）。space は targetRaySpace（指す向き）か gripSpace（握る位置）
  function pose(side, space = 'targetRaySpace') {
    const source = [...(session?.inputSources ?? [])].find(({ handedness }) => handedness === side);
    const frame = renderer.xr.getFrame?.();
    const base = renderer.xr.getReferenceSpace?.();
    if (!source?.[space] || !frame || !base) return null;
    return frame.getPose(source[space], base)?.transform.matrix ?? null;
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
    controllers,
    holdEyes,
    pose
  };
}
