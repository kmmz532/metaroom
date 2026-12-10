// 透け眉（前髪越しに眉毛を見せる表示）。avatar-loader の browOverlays を毎フレーム切り替える。
// 顔の正面側から見ているときだけ表示する（後頭部から透けて見えないように）。1人称では表示しない
export function updateBrowOverlays(overlays, { camera, actor, enabled, firstPerson = false }) {
  if (!overlays?.length) return;
  const dx = camera.position.x - actor.position.x;
  const dz = camera.position.z - actor.position.z;
  const front = Math.sin(actor.rotation.y) * dx + Math.cos(actor.rotation.y) * dz;
  const show = enabled && front > 0.15 && !firstPerson;
  for (const o of overlays) o.visible = show;
}
