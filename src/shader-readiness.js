// 見えている物のシェーダーが揃うまで描画を待ち、揃ってから描く。
// 画面を止めずに、見せる前の物のシェーダーを用意する場合は prepare(objects) を使う（描画の合間に少しずつ進める）。
// 部屋が揃った後は、その部屋の隠れている物（開くと見える扉の奥など）も同じ方法で用意する。
// 描いた瞬間に作ると、1つずつ完成を待つため画面が固まる。先にまとめて作り始めると GPU が並列に進め、その間も操作を受け付ける。
// 待つ間は前の画面が残る。包んだ関数は、描かなかったときに false を返す（レンダーターゲットに描いて画面へ写す効果は、false なら写さない）。
// createMetaroom が組み込み、起動時と、表示する部屋（登録先 room の group）が変わったときに働く。
import * as THREE from 'three';
import { keepOffscreen } from './context-release.js';
import { compileShadows, compilingCount, isCompiling, resetLights } from './shader-warmup.js';

// 未完成のシェーダーで描くと、残りがすべて完成するまで画面が固まる。そのため、準備が進む間は待ち続ける
const STALL_SECONDS = 30; // 準備が進まなくなってから、諦めて描くまでの時間。ほかのソフトが GPU を使っていると、10秒以上進まないことがある
const WAIT_SECONDS = 90; // 進んでいても、これを過ぎたら描く
const LOAD_SECONDS = 2; // 素材の読み込みを待つ時間の上限。過ぎたら先に描き、届いてから調べ直す
const PASSES = 8; // 調べ直す回数の上限
const SEND_PIXELS = 2 ** 22; // 続けて送る画像の画素数。送り過ぎると、次の呼び出しが順番待ちで止まる
const BATCH = 8; // まとめて作り始める物の数
const STEP_MS = 30; // 待つ間、1フレームで続けて準備する時間の目安。操作を受け付けないため、滑らかさより早さを優先する
const MAX_STEP_MS = 200; // 遅い端末では、フレームのほかの処理より長く続け、準備の割合を保つ

// 画面に出さない描画（シェーダーの準備など）を行う。この間は待たせない
let background = 0;
export function isDrawingInBackground() {
  return background > 0;
}

export function drawInBackground(draw) {
  background++;
  try {
    return draw();
  } finally {
    background--;
  }
}

// 描く物を、シェーダーが変わりうる組み合わせごとに1つずつ選ぶ。skip(object) が true の物は、子も含めて除く。
// 既定では隠れている物を除く。視点によって出し入れする物は userData.prepareHidden を true にすると、隠れていても含める
// （含めないと、初めて見えた瞬間にシェーダーの完成を待って画面が止まる）
const isLeftOut = (object) => !object.visible && object.userData.prepareHidden !== true;
export function shaderSamples(root, skip = isLeftOut) {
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

// renderer.compile は、呼ぶたびに場面全体から光源を探す。続けて呼ぶ間は、最初に調べた光源を渡す
function knowLights(scene) {
  const lights = [];
  scene.traverseVisible((object) => { if (object.isLight) lights.push(object); });
  const own = Object.getOwnPropertyDescriptor(scene, 'traverseVisible');
  return (run) => {
    scene.traverseVisible = (visit) => lights.forEach(visit);
    try {
      return run();
    } finally {
      if (own) Object.defineProperty(scene, 'traverseVisible', own);
      else delete scene.traverseVisible;
    }
  };
}

// テクスチャへ描く場合（鏡・水面・写真）は色の出力が違い、画面とは別のシェーダーになる
let offscreen = null;
export function compileSample(renderer, scene, camera, object, { toTexture = false } = {}) {
  if (!toTexture) return renderer.compile(object, camera, scene);
  offscreen ??= keepOffscreen(new THREE.WebGLRenderTarget(1, 1));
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
const showsScene = (object) => !isLeftOut(object) && ((object.material && rendersScene(object)) || object.children.some(showsScene));

// 映り込みの画像（scene.environment・envMap）を使う物。最初に準備すると、three.js が画像から映り込み用の絵をその場で作る
const reflects = (scene) => ({ material }) => [].concat(material).some((each) => each.envMap || (scene.environment && each.isMeshStandardMaterial));

// 作るシェーダーの一覧 [{ object, toTexture }]
export function shaderJobs(samples) {
  const passes = samples.some(rendersScene) ? [false, true] : [false];
  return passes.flatMap((toTexture) => samples.map((object) => ({ object, toTexture })));
}

// 準備が進む間は待ち、止まったら諦めるための時計。give(moved) は、諦めるときに true を返す
function createPatience(renderer, now) {
  const start = now();
  let movedAt = start;
  let left = -1;
  return {
    give(moved = false) {
      const time = now();
      const count = moved ? -1 : compilingCount(renderer);
      if (moved || count !== left) movedAt = time;
      left = count;
      return time - movedAt > STALL_SECONDS * 1000 || time - start > WAIT_SECONDS * 1000;
    }
  };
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

const sentVersions = new WeakMap(); // 画像 → 送った版。送り済みの画像のためには待たない

// 作り始めたシェーダーの完成を待ち、描く前の仕上げとテクスチャの GPU 転送を少しずつ進める。
// 次のフレームまで待つ必要があるときだけ 'wait' を yield する
export function* settleSteps(renderer, programs, objects) {
  while (isCompiling(renderer, programs)) yield 'wait';
  if (programs.length > 0) yield* drainSteps(renderer); // 完成していても、最初の問い合わせは GPU の順番を待つ
  for (const program of programs) {
    if (!renderer.info.programs.includes(program)) continue;
    program.getUniforms();
    program.getAttributes();
    yield;
  }
  let sent = 0;
  for (const texture of texturesOf(objects)) {
    renderer.initTexture(texture);
    yield;
    if (sentVersions.get(texture) === texture.version) continue;
    sentVersions.set(texture, texture.version);
    sent += (texture.image.width || 0) * (texture.image.height || 0);
    if (sent < SEND_PIXELS) continue;
    sent = 0;
    yield* drainSteps(renderer);
  }
}

// GPU が、これまでに頼んだ仕事（画像の転送など）を終えるまで待つ。溜まったまま描くと、終わるまで画面が固まる
export function* drainSteps(renderer) {
  const gl = renderer.getContext?.();
  const fence = gl?.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return;
  gl.flush();
  try {
    while (!gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) yield 'wait';
  } finally {
    gl.deleteSync(fence);
  }
}

// 物の一覧のシェーダーを作り始める。映り込みを描く物がシーンに見えていれば、その分も作る
export function compileObjects(renderer, scene, camera, objects) {
  compileSample(renderer, scene, camera, bundle(objects));
  if (showsScene(scene)) compileSample(renderer, scene, camera, bundle(objects), { toTexture: true });
}

// まとめて作り始めるための、物の並びを1つの物に見せる入れ物。
// renderer.compile は呼ぶたびにシーン全体のライトを調べるため、1つずつ渡すと遅い
const bundle = (objects) => ({
  traverse: (visit) => objects.forEach(visit),
  traverseVisible: (visit) => objects.forEach(visit)
});

const QUEUE_STEP_MS = 3; // 先行準備に、1フレームで続けて使う時間の目安

// 見せる前の物のシェーダーを、描画を続けながら用意する。prepare(objects) は { ready } を返し、用意が済むと ready が true になり、Promise の done が完了する。
// background: 急がない物。ほかに頼まれた物がすべて済んでから用意する
// step(camera) は、描く直前に、実際と同じ描画先・影の設定で毎フレーム呼ぶ
export function createShaderQueue({ renderer, scene, now = () => performance.now() }) {
  let queue = [];
  let running = null; // { ticket, steps }
  const shadows = []; // 影の素材の見本。消すとシェーダーも消えるため、物が見えるまで残す

  function* run({ objects, ticket }) {
    const known = new Set(renderer.info.programs);
    const camera = yield;
    if (renderer.shadowMap.enabled) shadows.push(compileShadows(renderer, scene, camera, bundle(objects)));
    compileObjects(renderer, scene, camera, objects);
    resetLights(renderer, scene, camera);
    yield 'wait';
    const programs = renderer.info.programs.filter((program) => !known.has(program));
    const patience = createPatience(renderer, now);
    for (const step of settleSteps(renderer, programs, objects)) {
      if (step === 'wait' && patience.give()) break;
      yield step;
    }
    ticket.finish();
  }
  return {
    get busy() { return running !== null || queue.length > 0; },
    prepare(objects, { background = false } = {}) {
      const ticket = { ready: false };
      ticket.done = new Promise((done) => {
        ticket.finish = () => { ticket.ready = true; done(); };
      });
      const entry = { objects: [...objects], ticket, background };
      const at = background ? -1 : queue.findIndex((each) => each.background);
      if (at < 0) queue.push(entry);
      else queue.splice(at, 0, entry);
      return ticket;
    },
    step(camera) {
      const start = now();
      while (running || queue.length) {
        if (!running) {
          const [next] = queue.splice(0, 1);
          running = { ticket: next.ticket, steps: run(next) };
          running.steps.next();
        }
        const { done, value } = running.steps.next(camera);
        if (done) running = null;
        if (value === 'wait' || now() - start > QUEUE_STEP_MS) return;
      }
    },
    // Context の復帰後に呼ぶ。作りかけのシェーダーは失われるため、待っている物は用意が済んだことにする（描くときに作り直される）
    clear() {
      const left = [running, ...queue];
      queue = [];
      running = null;
      for (const each of left) each?.ticket.finish();
      for (const sample of shadows.splice(0)) sample.dispose();
    }
  };
}

// others(): ほかの部屋のグループ（隠れている物の用意から除く。world/area-warmup.js が用意する）
// gather(): シェーダーを調べる前に進める処理（ジェネレーター）の一覧。描く物の数を減らすなど、最初に描く形を整える
// key(): 表示している内容の印。変わったら調べ直す / loading(): 表示している物の素材を読み込んでいる途中か / onReady(): 待つのを終えた
export function createShaderReadiness({ renderer, scene, key = () => '', loading = () => false, others = () => [], gather = () => [], onReady = () => {}, now = () => performance.now() }) {
  const ahead = createShaderQueue({ renderer, scene, now });
  let checked = null;
  let steps = null;
  let shadows = null;
  let changedAt = 0;
  let patience = null; // 素材の読み込みを待つ間は null
  let armed = false;
  let restedAt = Infinity; // 前のフレームで準備を区切った時刻

  function* prepare() {
    while (loading() && now() - changedAt < LOAD_SECONDS * 1000) yield 'wait';
    for (const work of gather()) yield* work;
    patience = createPatience(renderer, now);
    // カメラはフレームごとに受け取る
    let camera = yield;
    // 前の見本は、新しい見本を作った後に消す。同じシェーダーを作り直さずに済む
    const before = shadows;
    shadows = renderer.shadowMap.enabled ? compileShadows(renderer, scene, camera) : null;
    before?.dispose();
    // 待つ間に現れた物（読み込みを終えたアバターなど）があるため、増えなくなるまで調べ直す
    for (let i = 0; i < PASSES; i++) {
      const known = new Set(renderer.info.programs);
      const samples = shaderSamples(scene);
      const withLights = knowLights(scene);
      const jobs = shaderJobs(samples);
      // 映り込み用の絵は、ほかのシェーダーを頼む前に作る。後から作ると、それらの完成を待って画面が止まる
      const first = i === 0 ? samples.find(reflects(scene)) : null;
      if (first) {
        withLights(() => compileSample(renderer, scene, camera, first));
        camera = yield;
      }
      while (jobs.length) {
        const { toTexture } = jobs[0];
        const end = jobs.findIndex((job, index) => index === BATCH || job.toTexture !== toTexture);
        const objects = jobs.splice(0, end < 0 ? jobs.length : end).map((job) => job.object);
        withLights(() => compileSample(renderer, scene, camera, bundle(objects), { toTexture }));
        camera = yield;
      }
      if (i > 0 && renderer.info.programs.every((program) => known.has(program))) break;
      // 先行準備やアバターの読み込みが作りかけた物も、描くときに使うことがあるため待つ
      yield* settleSteps(renderer, [...renderer.info.programs], samples);
    }
    yield* drainSteps(renderer);
  }
  // 隠れている物は待たずに描き始め、続けて用意する。見える瞬間に作ると画面が止まる
  function prepareHidden() {
    const left = new Set(others());
    const seen = new Set(shaderSamples(scene));
    const hidden = shaderSamples(scene, (object) => left.has(object)).filter((object) => !seen.has(object));
    for (let i = 0; i < hidden.length; i += BATCH) ahead.prepare(hidden.slice(i, i + BATCH), { background: true });
  }
  // 揃ったら true。長い処理のため、フレームに分ける
  function ready(camera) {
    if (!steps) return true;
    const start = now();
    const limit = Math.min(MAX_STEP_MS, Math.max(STEP_MS, (start - restedAt) * 2));
    let step;
    do step = steps.next(camera);
    while (!step.done && step.value !== 'wait' && now() - start < limit);
    restedAt = now();
    resetLights(renderer, scene, camera);
    if (!step.done && !patience?.give(step.value !== 'wait')) return false;
    steps = null;
    prepareHidden();
    onReady();
    return true;
  }
  return {
    // 次の1回の描画を、画面への描画として扱う。描画の直前に呼ぶ
    // （写真などの描画は待たせない）
    arm() {
      armed = true;
    },
    waiting: () => steps !== null,
    // 物（three.js のオブジェクトか、その配列）を見せる前に、シェーダーを用意する。シーンに入れる前の物でもよい
    prepare: (object) => ahead.prepare([].concat(object).flatMap((each) => shaderSamples(each, () => false))),
    preparing: () => ahead.busy,
    invalidate() {
      ahead.clear();
      steps = null;
      checked = null;
      shadows?.dispose();
      shadows = null;
    },
    // フック render:frame に渡す。描く関数を包む
    wrap(draw, camera) {
      if (!armed || background) return draw;
      armed = false;
      return () => {
        // VR は、1フレームでも抜けると乱れるため待たせない
        if (renderer.xr.isPresenting) {
          steps = null;
          ahead.step(camera);
          return draw();
        }
        const current = key();
        if (current !== checked) {
          checked = current;
          changedAt = now();
          patience = null;
          steps = prepare();
          restedAt = Infinity;
        }
        if (!ready(camera)) return false;
        ahead.step(camera);
        // 影の素材の見本は、描いた後も残す。最初の描画で影の範囲になかった物が、後で同じシェーダーを使う
        return draw();
      };
    }
  };
}
