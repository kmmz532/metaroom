// WebGL Contextの喪失をくり返してもメモリが増えないよう、Three.jsが残した古い登録を外す。
// Three.js（r168）はContextの復帰で内部の管理を作り直し、形状・素材・テクスチャに 'dispose' の処理を登録し直すが、
// 前の登録を外さない。そのため、作り直す前の管理が全て残る。登録し直した処理は、別の関数でも中身が同じになる。
// 同じ物に中身の同じ処理が並んでいれば、最後の1つだけを残す。処理は呼ばず、アプリ側の登録も通知しない。
const isResource = (value) => Boolean(value?.isTexture || value?.isRenderTarget);

function keepLatest(resource) {
  // 登録の一覧を取得する公開APIはない
  const listeners = resource._listeners?.dispose;
  if (!(listeners?.length > 1)) return;
  const latest = new Map(listeners.map((listener) => [String(listener), listener]));
  for (const listener of [...listeners])
    if (latest.get(String(listener)) !== listener) resource.removeEventListener('dispose', listener);
}

// シーンに入れずに使い続ける描画先など。破棄すると対象から外れる
const offscreen = new Set();
export function keepOffscreen(resource) {
  offscreen.add(resource);
  resource.addEventListener('dispose', () => offscreen.delete(resource));
  return resource;
}

export function releaseStaleContexts(scene) {
  const seen = new Set();
  const visit = (resource) => {
    if (!resource || seen.has(resource)) return;
    seen.add(resource);
    keepLatest(resource);
    if (resource.isRenderTarget) for (const texture of [...resource.textures, resource.depthTexture]) visit(texture);
    if (!resource.isMaterial) return;
    for (const value of Object.values(resource)) if (isResource(value)) visit(value);
    for (const uniform of Object.values(resource.uniforms ?? {}))
      for (const value of [uniform?.value].flat()) if (isResource(value)) visit(value);
  };
  for (const resource of offscreen) visit(resource);
  for (const value of [scene.background, scene.environment]) if (isResource(value)) visit(value);
  scene.traverse((object) => {
    for (const resource of [
      object, object.geometry, object.skeleton?.boneTexture, object.morphTexture, object.shadow?.map, object.shadow?.mapPass,
      object.customDepthMaterial, object.customDistanceMaterial, object.material
    ].flat()) visit(resource);
  });
}
