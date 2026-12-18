// 見えている物のシェーダーが揃うまで描画を待ち、揃ってから描く。
// 描いた瞬間に作ると、1つずつ完成を待つため画面が固まる。先にまとめて作り始めると GPU が並列に進め、その間も操作を受け付ける。
// 待つ間は前の画面が残る。createMetaroom が組み込み、起動時と、表示するエリア（登録先 area の group）が変わったときに働く。
import * as THREE from 'three';
import { compileShadows, resetLights } from './shader-warmup.js';

const WAIT_SECONDS = 6; // 待つ時間の上限。過ぎたら、揃っていなくても描く
const STEP_MS = 12; // 1フレームで続けてシェーダーを作り始める時間の目安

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

// key(): 表示している内容の印。変わったら調べ直す
export function createShaderReadiness({ renderer, scene, key = () => '', now = () => performance.now() }) {
  let checked = null;
  let known = new Set();
  let jobs = [];
  let pending = [];
  let shadows = null;
  let deadline = 0;
  let armed = false;

  function begin(camera) {
    known = new Set(renderer.info.programs);
    jobs = shaderJobs(shaderSamples(scene));
    shadows?.dispose();
    shadows = renderer.shadowMap.enabled ? compileShadows(renderer, scene, camera) : null;
    deadline = now() + WAIT_SECONDS * 1000;
  }
  // 揃ったら true。作り始める処理も長いため、フレームに分ける
  function ready(camera) {
    if (jobs.length) {
      const start = now();
      do {
        const { object, toTexture } = jobs.shift();
        compileSample(renderer, scene, camera, object, { toTexture });
      } while (jobs.length && now() - start < STEP_MS);
      resetLights(renderer, scene, camera);
      if (!jobs.length) pending = renderer.info.programs.filter((program) => !known.has(program));
    }
    pending = pending.filter((program) => !program.isReady());
    if (now() >= deadline) {
      jobs = [];
      pending = [];
    }
    return !jobs.length && !pending.length;
  }
  return {
    // 次の1回の描画を、画面への描画として扱う。描画の直前に呼ぶ
    // （写真などの描画は待たせない）
    arm() {
      armed = true;
    },
    waiting: () => jobs.length > 0 || pending.length > 0,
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
          begin(camera);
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
