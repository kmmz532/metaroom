// 周りを映して揺らぐ円い水面。見た目の計算は three.js の Water2（MIT）に基づく。
// Water2 は映り込みと屈折を必ず同じフレームに、画面全体の範囲で描く。ここでは次の2点で負荷を抑える。
//   - 映り込みと屈折を別のフレームに描く。それぞれが、描いたときの投影を持つ
//   - 画面のうち水面が占める範囲だけを描く。範囲の外の物は描画の対象から外れる
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { Refractor } from 'three/addons/objects/Refractor.js';
import { createRedrawBudget } from '../../redraw-budget.js';

const CYCLE = 0.15; // 波の周期
const RIPPLE = 0.05; // 波で像をずらす量（画面に対する割合）
const MARGIN = 0.03; // 波でずれた先も像に含めるための余白（NDC）
const TEXELS_PER_PIXEL = 2; // 遠くの小さな水面で像が細かくなりすぎ、ちらつくことを防ぐ
const FAR_INTERVAL = 12; // 遠い水面を映し直す間隔（フレーム）

const vertexShader = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
uniform mat4 reflectionMatrix;
uniform mat4 refractionMatrix;
varying vec4 vReflection;
varying vec4 vRefraction;
varying vec2 vUv;
varying vec3 vToEye;
void main() {
  vUv = uv;
  vReflection = reflectionMatrix * vec4(position, 1.0);
  vRefraction = refractionMatrix * vec4(position, 1.0);
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vToEye = cameraPosition - worldPosition.xyz;
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;

const fragmentShader = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
uniform sampler2D reflectionMap;
uniform sampler2D refractionMap;
uniform sampler2D normalMap0;
uniform sampler2D normalMap1;
uniform vec2 reflectionScale;
uniform vec2 refractionScale;
uniform vec2 flowDirection;
uniform vec2 flow;
uniform vec3 color;
uniform float reflectivity;
uniform float scale;
varying vec4 vReflection;
varying vec4 vRefraction;
varying vec2 vUv;
varying vec3 vToEye;
const float halfCycle = ${CYCLE / 2};
void main() {
  #include <logdepthbuf_fragment>
  vec2 direction = vec2(-flowDirection.x, flowDirection.y);
  vec4 normal0 = texture2D(normalMap0, vUv * scale + direction * flow.x);
  vec4 normal1 = texture2D(normalMap1, vUv * scale + direction * flow.y);
  vec4 mixed = mix(normal0, normal1, abs(halfCycle - flow.x) / halfCycle);
  vec3 normal = normalize(vec3(mixed.r * 2.0 - 1.0, mixed.b, mixed.g * 2.0 - 1.0));
  float theta = max(dot(normalize(vToEye), normal), 0.0);
  float reflectance = reflectivity + (1.0 - reflectivity) * pow(1.0 - theta, 5.0);
  vec3 reflection = vReflection.xyz / vReflection.w;
  vec3 refraction = vRefraction.xyz / vRefraction.w;
  vec2 ripple = normal.xz * ${RIPPLE};
  vec4 reflected = texture2D(reflectionMap, reflection.xy + reflection.z * ripple * reflectionScale);
  vec4 refracted = texture2D(refractionMap, refraction.xy + refraction.z * ripple * refractionScale);
  gl_FragColor = vec4(color, 1.0) * mix(refracted, reflected, reflectance);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

const corner = new THREE.Vector4();
const toClip = new THREE.Matrix4();
const FULL = { minX: -1, maxX: 1, minY: -1, maxY: 1 };

function widen(min, max, least) {
  const size = Math.min(2, Math.max(max - min, least));
  const start = THREE.MathUtils.clamp((min + max - size) / 2, -1, 1 - size);
  return [start, start + size];
}

// 半径 radius の円（ローカルの XY 平面）が画面に占める範囲（NDC）。画面に入らなければ null。
// least は範囲の最小の幅と高さ
export function screenBounds(camera, matrixWorld, radius, least = { x: 0, y: 0 }) {
  toClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(matrixWorld);
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  let behind = 0;
  for (const x of [-radius, radius]) {
    for (const y of [-radius, radius]) {
      corner.set(x, y, 0, 1).applyMatrix4(toClip);
      if (corner.w <= 1e-3) {
        behind++;
        continue;
      }
      minX = Math.min(minX, corner.x / corner.w);
      maxX = Math.max(maxX, corner.x / corner.w);
      minY = Math.min(minY, corner.y / corner.w);
      maxY = Math.max(maxY, corner.y / corner.w);
    }
  }
  if (behind === 4) return null;
  if (behind) return FULL; // 一部がカメラの後ろへ回り込むと、投影した範囲を求められない
  if (maxX < -1 || minX > 1 || maxY < -1 || minY > 1) return null;
  [minX, maxX] = widen(Math.max(-1, minX - MARGIN), Math.min(1, maxX + MARGIN), least.x);
  [minY, maxY] = widen(Math.max(-1, minY - MARGIN), Math.min(1, maxY + MARGIN), least.y);
  return { minX, maxX, minY, maxY };
}

const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
const FLIP = new THREE.Matrix4().makeScale(-1, 1, 1);
const crop = new THREE.Matrix4();
const bufferSize = new THREE.Vector2();
const self = new THREE.Vector3();
const eye = new THREE.Vector3();

// normals: 法線マップ2枚 / size: 像の1辺の画素数 / distance・interval: water プラグインの設定と同じ
export function createReflectiveSurface({ radius, color, size, normals, distance, interval, flowSpeed, budget = createRedrawBudget() }) {
  const geometry = new THREE.CircleGeometry(radius, 48);
  const options = { textureWidth: size, textureHeight: size };
  const reflector = new Reflector(geometry, options);
  const refractor = new Refractor(geometry, options);
  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    reflectionMap: { value: reflector.getRenderTarget().texture },
    refractionMap: { value: refractor.getRenderTarget().texture },
    reflectionMatrix: { value: new THREE.Matrix4() },
    refractionMatrix: { value: new THREE.Matrix4() },
    reflectionScale: { value: new THREE.Vector2() },
    refractionScale: { value: new THREE.Vector2() },
    normalMap0: { value: normals[0] },
    normalMap1: { value: normals[1] },
    flowDirection: { value: new THREE.Vector2(1, 0.4) },
    flow: { value: new THREE.Vector2(0, CYCLE / 2) },
    color: { value: new THREE.Color(color) },
    reflectivity: { value: 0.025 },
    scale: { value: 0.8 }
  };
  const material = new THREE.ShaderMaterial({ name: 'ReflectiveWater', uniforms, vertexShader, fragmentShader, transparent: true, fog: true });
  const mesh = new THREE.Mesh(geometry, material);
  // 鏡像は左右が反転する
  const passes = [
    { pass: reflector, matrix: uniforms.reflectionMatrix.value, scale: uniforms.reflectionScale.value, flipped: true },
    { pass: refractor, matrix: uniforms.refractionMatrix.value, scale: uniforms.refractionScale.value, flipped: false }
  ];
  const view = new THREE.Camera(); // 描く範囲だけに絞ったカメラ
  view.matrixWorldAutoUpdate = false;

  function draw({ pass, matrix, scale, flipped }, bounds, renderer, scene, camera) {
    const [minX, maxX] = flipped ? [-bounds.maxX, -bounds.minX] : [bounds.minX, bounds.maxX];
    const { minY, maxY } = bounds;
    const x = 2 / (maxX - minX);
    const y = 2 / (maxY - minY);
    crop.set(x, 0, 0, (-(maxX + minX) * x) / 2, 0, y, 0, (-(maxY + minY) * y) / 2, 0, 0, 1, 0, 0, 0, 0, 1);
    view.matrixWorld.copy(camera.matrixWorld);
    view.matrixWorldInverse.copy(camera.matrixWorldInverse);
    view.projectionMatrix.multiplyMatrices(crop, camera.projectionMatrix);
    view.far = camera.far;
    view.viewport = camera.viewport;
    matrix.multiplyMatrices(BIAS, crop);
    if (flipped) matrix.multiply(FLIP);
    matrix.multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    scale.set(flipped ? -x : x, y);
    pass.matrixWorld.copy(mesh.matrixWorld);
    pass.onBeforeRender(renderer, scene, view);
  }

  // renderer.info.render.frame は映り込みの描画でも進むため、この水面を描いた回数で数える
  let frame = 0;
  let last;
  let next = 0;
  function redraw(renderer, scene, camera) {
    self.setFromMatrixPosition(mesh.matrixWorld);
    eye.setFromMatrixPosition(camera.matrixWorld);
    const every = self.distanceToSquared(eye) > distance * distance ? FAR_INTERVAL : interval;
    // 初回は両方の像を揃える。以後は1フレームに片方ずつ描き、every フレームで両方を一巡する
    const both = last === undefined || every < 2;
    if (!both && frame - last < Math.floor(every / 2)) return;
    renderer.getDrawingBufferSize(bufferSize);
    const least = { x: (2 * size) / TEXELS_PER_PIXEL / bufferSize.x, y: (2 * size) / TEXELS_PER_PIXEL / bufferSize.y };
    const bounds = screenBounds(camera, mesh.matrixWorld, radius, least);
    if (!bounds) return;
    const drawn = budget.run(() => {
      mesh.visible = false;
      try {
        for (const entry of both ? passes : [passes[next]]) draw(entry, bounds, renderer, scene, camera);
      } finally {
        mesh.visible = true;
      }
    });
    if (!drawn) return;
    if (!both) next = 1 - next;
    last = frame;
  }
  mesh.onBeforeRender = (renderer, scene, camera) => {
    frame++;
    redraw(renderer, scene, camera);
    // 波は、映し直す間隔に関わらず毎フレーム流す
    const flow = uniforms.flow.value;
    flow.x = ((performance.now() / 1000) * flowSpeed) % CYCLE;
    flow.y = (flow.x + CYCLE / 2) % CYCLE;
  };
  function dispose() {
    reflector.dispose();
    refractor.dispose();
    geometry.dispose();
    material.dispose();
  }
  return { mesh, dispose };
}
