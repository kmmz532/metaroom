// 環境光（AmbientLight・HemisphereLight）を金属にも反射させる。
// Three.jsの環境光は拡散反射だけに働くため、拡散反射のない金属は、映り込みの画像がないと黒くなる。
// 周囲が一様に明るい場合の映り込みとみなして加える。明るさは部屋の環境光に従い、金属でない材質の見え方は変わらない。
import { ShaderChunk } from 'three';

const CHUNK = 'lights_physical_pars_fragment';
const DIFFUSE = 'reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
// 金属でない材質の反射率は 0.04。それを超える分を金属の反射とみなす
const METAL = 'reflectedLight.indirectSpecular += irradiance * BRDF_Lambert( max( material.specularColor - vec3( 0.04 ), vec3( 0.0 ) ) );';

// シェーダーを作る前に呼ぶ。何度呼んでもよい
export function reflectAmbientOnMetal() {
  const source = ShaderChunk[CHUNK];
  if (source.includes(METAL)) return true;
  if (!source.includes(DIFFUSE)) return false; // Three.jsの版が変わった場合は、元のままとする
  ShaderChunk[CHUNK] = source.replace(DIFFUSE, `${DIFFUSE}\n\t${METAL}`);
  return true;
}
