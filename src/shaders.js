// シェーダー（GLSL）を名前から引き、上書きできるようにする。
// 引く順番は、登録先 shader（プラグインが登録した { vertex?, fragment? }）→ files（各プラグインの assets/ と
// アプリの assets/ に置いた .vsh・.fsh。virtual:metaroom-assets の shaders）→ コードに書いた既定。
// 頂点と断片は別々に上書きできる。最後にフック shader:source（書き換え）で手を加えられる
//
//   const shaders = createShaders({ files, registries, hooks })
//   shaders.source(name, defaults): { vertex, fragment }
//   shaders.material(name, { vertex, fragment, ...ShaderMaterial の値 }): THREE.ShaderMaterial
import * as THREE from 'three';

export function createShaders({ files = {}, registries, hooks } = {}) {
  const registered = (name) => (registries?.has('shader') ? registries.of('shader').get(name) : null);
  function source(name, defaults = {}) {
    const result = {};
    for (const kind of ['vertex', 'fragment'])
      result[kind] = registered(name)?.[kind] ?? files[name]?.[kind] ?? defaults[kind] ?? null;
    return hooks ? hooks.applyFilters('shader:source', result, name) : result;
  }
  return {
    source,
    names: () => [
      ...new Set([
        ...Object.keys(files),
        ...(registries
          ?.of('shader')
          ?.entries()
          .map(([n]) => n) ?? [])
      ])
    ],
    material(name, { vertex, fragment, ...options } = {}) {
      const { vertex: vertexShader, fragment: fragmentShader } = source(name, { vertex, fragment });
      return new THREE.ShaderMaterial({ ...options, vertexShader, fragmentShader });
    }
  };
}
