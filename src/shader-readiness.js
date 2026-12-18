// 見えている物のシェーダーが揃うまで描画を待ち、揃ってから描く。
// 描いた瞬間に作ると、1つずつ完成を待つため画面が固まる。先にまとめて作り始めると GPU が並列に進め、その間も操作を受け付ける。
// 待つ間は前の画面が残る。createMetaroom が組み込み、起動時と、表示するエリア（登録先 area の group）が変わったときに働く。
import * as THREE from 'three';
import { compileShadows, resetLights } from './shader-warmup.js';

const WAIT_SECONDS = 6; // 待つ時間の上限。過ぎたら、揃っていなくても描く
const LOAD_SECONDS = 2; // 素材の読み込みを待つ時間の上限。過ぎたら先に描き、届いてから調べ直す
const STEP_MS = 12; // 待つ間、1フレームで続けて準備する時間の目安

// 画面に出さない描画（シェーダーの準備など）を行う。この間は待たせない
let background = 0;
export function drawInBackground(draw) {
  background++;
  try {
    return draw();
  } finally {
    background--;
  }
}

// 描く物を、シェーダーが変わりうる組み合わせごとに1つずつ選ぶ。skip(object) が true の物は、子も含めて除く
export function shaderSamples(root, skip = (object) => !object.visible) {
  const found = new Map();
  const visit = (object) => {
    if (skip(object)) return;
    if (object.material) {
      const { geometry } = object;
      const shape = [
        object.isSkinnedMesh,
        object.isInstancedMesh,
        object.receiveShadow,
        Boolean(geometry?.attributes.color),
        Boolean(geometry?.attributes.tangent)
      ];
      const key = [...[].concat(object.material).map((m) => m.uuid), ...shape].join();
      if (!found.has(key)) found.set(key, object);
    }
    for (const child of object.children) visit(child);
  };
  visit(root);
  return [...found.values()];
}

// テクスチャへ描く場合（鏡・水面・写真）は色の出力が違い、画面とは別のシェーダーになる
let offscreen = null;
export function compileSample(renderer, scene, camera, object, { toTexture = false } = {}) {
  if (!toTexture) return renderer.compile(object, camera, scene);
  offscreen ??= new THREE.WebGLRenderTarget(1, 1);
  const target = renderer.getRenderTarget();
  renderer.setRenderTarget(offscreen);
  try {
    return renderer.compile(object, camera, scene);
  } finally {
    renderer.setRenderTarget(target);
  }
}

// 鏡や水面のように、描く直前に場面をもう一度テクスチャへ描く物
const rendersScene = (object) => object.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender;

// 作るシェーダーの一覧 [{ object, toTexture }]
export function shaderJobs(samples) {
  const passes = samples.some(rendersScene) ? [false, true] : [false];
  return passes.flatMap((toTexture) => samples.map((object) => ({ object, toTexture })));
}

const texturesOf = (objects) => {
  const textures = new Set();
  for (const { material } of objects) {
    for (const value of [].concat(material ?? []).flatMap((item) => Object.values(item))) {
      if (value?.isTexture && value.image && !value.isRenderTargetTexture && !value.isVideoTexture) textures.add(value);
    }
  }
  return textures;
};

// 作り始めたシェーダーの完成を待ち、描く前の仕上げとテクスチャの GPU 転送を少しずつ進める。
// 次のフレームまで待つ必要があるときだけ 'wait' を yield する
export function* settleSteps(renderer, programs, objects) {
  while (programs.some((program) => !program.isReady())) yield 'wait';
  for (const program of programs) {
    if (!renderer.info.programs.includes(program)) continue;
    program.getUniforms();
    program.getAttributes();
    yield;
  }
  for (const texture of texturesOf(objects)) {
    renderer.initTexture(texture);
    yield;
  }
}

// key(): 表示している内容の印。変わったら調べ直す / loading(): 表示している物の素材を読み込んでいる途中か
export function createShaderReadiness({ renderer, scene, key = () => '', loading = () => false, now = () => performance.now() }) {
  let checked = null;
  let steps = null;
  let shadows = null;
  let changedAt = 0;
  let deadline = 0;
  let armed = false;

  function* prepare() {
    while (loading() && now() - changedAt < LOAD_SECONDS * 1000) yield 'wait';
    deadline = now() + WAIT_SECONDS * 1000;
    const samples = shaderSamples(scene);
    // カメラはフレームごとに受け取る
    let camera = yield;
    shadows?.dispose();
    shadows = renderer.shadowMap.enabled ? compileShadows(renderer, scene, camera) : null;
    for (const { object, toTexture } of shaderJobs(samples)) {
      compileSample(renderer, scene, camera, object, { toTexture });
      camera = yield;
    }
    // 先行準備やアバターの読み込みが作りかけた物も、描くときに使うことがあるため待つ
    yield* settleSteps(renderer, [...renderer.info.programs], samples);
  }
  // 揃ったら true。長い処理のため、フレームに分ける
  function ready(camera) {
    if (!steps) return true;
    const start = now();
    let step;
    do step = steps.next(camera);
    while (!step.done && step.value !== 'wait' && now() - start < STEP_MS);
    resetLights(renderer, scene, camera);
    if (step.done || now() >= deadline) steps = null;
    return !steps;
  }
  return {
    // 次の1回の描画を、画面への描画として扱う。描画の直前に呼ぶ
    // （写真などの描画は待たせない）
    arm() {
      armed = true;
    },
    waiting: () => steps !== null,
    // フック render:frame に渡す。描く関数を包む
    wrap(draw, camera) {
      if (!armed || background) return draw;
      armed = false;
      return () => {
        // テクスチャを経由する効果と VR は、1フレームでも抜けると乱れるため待たせない
        if (renderer.getRenderTarget() || renderer.xr.isPresenting) return draw();
        const current = key();
        if (current !== checked) {
          checked = current;
          changedAt = now();
          deadline = Number.POSITIVE_INFINITY;
          steps = prepare();
        }
        if (!ready(camera)) return undefined;
        const result = draw();
        // 影を1度描けば、影の素材の見本は要らない
        shadows?.dispose();
        shadows = null;
        return result;
      };
    }
  };
}
