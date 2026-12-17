// シェーダー（GLSL）を名前から引き、上書きできるようにする。
// 引く順番は、登録先 shader（プラグインが登録した { vertex?, fragment? }）→ files（各プラグインの assets/ と
// アプリの assets/ に置いた .vsh・.fsh。virtual:metaroom-assets の shaders）→ コードに書いた既定。
// 頂点と断片は別々に上書きできる。最後にフック shader:source（書き換え）で手を加えられる
//
//   const shaders = createShaders({ files, registries, hooks })
//   shaders.source(name, defaults): { vertex, fragment }
//   shaders.material(name, { vertex, fragment, ...ShaderMaterial の値 }): THREE.ShaderMaterial
//   shaders.extend(material, name, { vertex, fragment, uniforms }): three.js の標準の素材を複製し、GLSL を加えたもの
//     頂点には void extendVertex(inout vec3 position)、断片には void extendFragment(inout vec4 color) を書く（片方でもよい）。
//     position は物のローカル座標、color は照明を計算した後の色（リニア）
import * as THREE from 'three';

// 標準の素材のシェーダーで、GLSL の関数を呼ぶ位置
const EXTEND = {
  vertex: ['vertexShader', '#include <begin_vertex>', 'extendVertex(transformed);'],
  fragment: ['fragmentShader', '#include <opaque_fragment>', 'extendFragment(gl_FragColor);']
};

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
    },
    extend(base, name, { vertex, fragment, uniforms = {} } = {}) {
      const glsl = source(name, { vertex, fragment });
      const material = base.clone();
      // 元の素材がすでにシェーダーを書き換えていれば、その後に加える（clone では引き継がれない）
      const baseKey = base.customProgramCacheKey();
      material.onBeforeCompile = (shader, renderer) => {
        base.onBeforeCompile(shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        for (const [kind, [key, chunk, call]] of Object.entries(EXTEND)) {
          if (!glsl[kind]) continue;
          if (!shader[key].includes(chunk))
            throw new Error(`素材 ${base.type} には、シェーダー ${name} を加えられません`);
          // 重ねて加えても関数の名前がぶつからないよう、番号を付ける
          const fn = call.slice(0, call.indexOf('('));
          const numbered = `${fn}${shader[key].split('// extend:').length}`;
          const code = glsl[kind].replaceAll(fn, numbered);
          // 呼び出しは目印の直前に入れ、加えた順に並べる
          const mark = '// extend-end';
          if (!shader[key].includes(mark)) shader[key] = shader[key].replace(chunk, () => `${chunk}\n${mark}`);
          shader[key] = shader[key]
            .replace('void main() {', () => `// extend:${name}\n${code}\nvoid main() {`)
            .replace(mark, () => `${call.replace(fn, numbered)}\n${mark}`);
        }
      };
      material.customProgramCacheKey = () => `${baseKey}|${name}|${glsl.vertex}|${glsl.fragment}`;
      return material;
    }
  };
}
