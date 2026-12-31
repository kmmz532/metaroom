// 表示する前に、影の画像を描くシェーダーも作っておく。
// renderer.compile は影の分を作らないため、そのままでは、影を落とす物が現れた瞬間に描画が止まる
import * as THREE from 'three';
import { keepOffscreen } from './context-release.js';

// 完成を待つシェーダーが残っているか。待つ間に破棄されたものは完成にならないため、数えない
export const isCompiling = (renderer, programs) =>
  programs.some((program) => renderer.info.programs.includes(program) && !program.isReady());

// 完成していないシェーダーの数。準備が進んでいるかを調べる
export const compilingCount = (renderer) => renderer.info.programs.filter((program) => !program.isReady()).length;

const SHADOW_SIDE = {
  [THREE.FrontSide]: THREE.BackSide,
  [THREE.BackSide]: THREE.FrontSide,
  [THREE.DoubleSide]: THREE.DoubleSide
};
const offscreen = keepOffscreen(new THREE.WebGLRenderTarget(1, 1));

// シーンの物の影に使うシェーダーを作り始める。three.js が影に使う素材（WebGLShadowMap の getDepthMaterial）と同じ設定にすると、
// 同じシェーダーが使い回される。root を渡すと、その中の物だけを対象にする。戻り値の dispose() を呼ぶまで、シェーダーが残る
export function compileShadows(renderer, scene, camera, root = scene) {
  const group = new THREE.Group();
  const materials = [];
  const seen = new Set();
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    for (const source of [].concat(mesh.material)) {
      if (!source || source.transparent || source.isOutline) continue;
      const side = source.shadowSide ?? SHADOW_SIDE[source.side];
      // 同じシェーダーになる組み合わせは1つだけ作る
      const { morphAttributes, attributes } = mesh.geometry;
      const key = [
        side,
        mesh.isSkinnedMesh,
        mesh.isInstancedMesh,
        mesh.isBatchedMesh,
        Boolean(attributes.color || attributes.tangent),
        ...Object.entries(morphAttributes).map(([name, list]) => name + list.length),
        source.alphaTest > 0,
        source.map?.channel,
        source.alphaMap?.channel
      ].join();
      if (seen.has(key)) continue;
      seen.add(key);
      const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side });
      material.alphaTest = source.alphaTest;
      material.map = source.map ?? null;
      material.alphaMap = source.alphaMap ?? null;
      const copy = mesh.clone(false);
      copy.material = material;
      materials.push(material);
      group.add(copy);
    }
  });
  const target = renderer.getRenderTarget();
  const { fog } = scene;
  renderer.setRenderTarget(offscreen);
  scene.fog = null;
  try {
    renderer.compile(group, camera, scene);
  } finally {
    scene.fog = fog;
    renderer.setRenderTarget(target);
  }
  return {
    dispose() {
      for (const material of materials) material.dispose();
    }
  };
}

// 別のライトの数でシェーダーを作った後に呼び、次の影の描画が今のシーンのライトの数で行われるようにする
export function resetLights(renderer, scene, camera) {
  renderer.compile(new THREE.Group(), camera, scene);
}

// 作り始めたシェーダーの完了を待ち、少しずつ使える状態にする。1回の処理が長引かないよう、フレームを空けながら進める
export async function settlePrograms(renderer, programs, nextFrame, timeout = 8000, signal = null) {
  const until = performance.now() + timeout;
  while (!signal?.aborted && performance.now() < until && isCompiling(renderer, programs)) await nextFrame();
  if (signal?.aborted) return false;
  for (const program of programs) {
    if (signal?.aborted) return false;
    if (!renderer.info.programs.includes(program)) continue;
    const start = performance.now();
    program.getUniforms();
    program.getAttributes();
    if (performance.now() - start > 2) await nextFrame();
    if (signal?.aborted) return false;
  }
  return true;
}
