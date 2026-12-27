// クリックや狙いの位置を、3D の光線に直す。
// 位置は画面の座標（-1〜1 の x・y）。VR のコントローラーのように画面を通さずに指す入力は、ray（世界座標の { origin, direction }）を加える

// ポインターのイベントから狙いの位置を求める。ポインターロック中は画面の中央。求められなければ null
export function pointerAt(event) {
  if (event?.ray) return { x: 0, y: 0, ray: event.ray };
  if (globalThis.document?.pointerLockElement) return { x: 0, y: 0 };
  const rect = event?.target?.getBoundingClientRect?.();
  if (!rect?.width || !rect?.height) return null;
  return {
    x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
    y: 1 - ((event.clientY - rect.top) / rect.height) * 2
  };
}

export function aimRay(raycaster, at, camera) {
  if (at.ray) {
    raycaster.set(at.ray.origin, at.ray.direction);
    raycaster.camera = camera;
  } else raycaster.setFromCamera(at, camera);
  return raycaster;
}
