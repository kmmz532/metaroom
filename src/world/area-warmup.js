// まだ表示していないエリアの準備。初めて見えた瞬間に描画が止まらないよう、シェーダーのコンパイルと
// テクスチャの GPU 転送を、今いるエリアにいる間に1フレームずつ済ませる。
// 対象は、登録先 area の値に group を持つエリア。area.prepare()（省略可。Promise を返せる）は最初に呼び、完了を待つ
// （素材を後から差し替えるとシェーダーを作り直すため、差し替える素材の読み込みに使う）
// 入るまで中身を作らないエリアは、group の代わりに area.preview() で見本を返す（Promise でもよい）。
//   { group, show(draw), dispose() }
//     group: 見本のグループ（シーンに入れておく） / show(draw): エリアにいるときのライトや霧にして draw を呼び、元に戻す
//     dispose(): 準備が終わったとき、または先にそのエリアへ入ったときに呼ぶ
import { compileSample, drawInBackground, shaderJobs, shaderSamples } from '../shader-readiness.js';
import { buildArea } from './area-build.js';
import { compileShadows, resetLights } from '../shader-warmup.js';

const START_SECONDS = 3; // 起動の処理と重ならないよう、始めるまでに空ける時間
const READY_SECONDS = 20; // コンパイルを待つ時間の上限
const COMPILE_PROGRAMS = 2; // 1フレームで作り始めるシェーダーの数。まとめて頼むと GPU の側が詰まり、描画が止まる
const STEP_MS = 4; // 1フレームで続けて処理する時間の目安

// options
//   areas: 登録先 area / currentId(): 今いるエリア / busy(): エリアを移る途中か
//   wrap(draw): 実際の描画と同じフックで包んだ関数を返す（影などのライトの設定もシェーダーの一部のため）
export function createAreaWarmup({ renderer, scene, camera, areas, currentId, busy = () => false, wrap = (draw) => draw }) {
  const done = new Set();
  let clock = 0;
  let running = null;

  // エリアだけを表示した状態で draw を呼ぶ（ライトの数もシェーダーの一部のため）
  function showing(id, preview, draw) {
    const groups = areas.entries().filter(([, area]) => area.group);
    const visible = groups.map(([, area]) => area.group.visible);
    drawInBackground(() => {
      try {
        for (const [other, area] of groups) area.group.visible = other === id;
        const run = () => wrap(draw)();
        if (preview?.show) preview.show(run);
        else run();
      } finally {
        groups.forEach(([, area], i) => (area.group.visible = visible[i]));
      }
      wrap(() => resetLights(renderer, scene, camera))();
    });
  }

  // エリアを表示している間に描く物
  function samples(id) {
    const others = new Set(areas.entries().filter(([other, area]) => area.group && other !== id).map(([, area]) => area.group));
    return shaderSamples(scene, (object) => others.has(object));
  }

  // Promise の完了を、フレームごとに確かめながら待つ
  function* settled(id, load) {
    let result;
    let ready = false;
    Promise.resolve()
      .then(load)
      .then((value) => (result = value))
      .catch((error) => console.warn('Area preparation failed', id, error))
      .then(() => (ready = true));
    while (!ready) yield;
    return result;
  }

  function* warm(id, area) {
    while (!buildArea(area, STEP_MS)) yield;
    if (area.prepare) yield* settled(id, () => area.prepare());
    if (area.group) return yield* warmGroup(id, area.group);
    // 見本を作っている間に打ち切られても片付ける
    let stopped = false;
    let preview = null;
    try {
      yield* settled(id, async () => {
        const made = await area.preview();
        if (stopped) made?.dispose?.();
        else preview = made;
      });
      if (preview) yield* warmGroup(id, preview.group, preview);
    } finally {
      stopped = true;
      preview?.dispose?.();
    }
  }

  function* warmGroup(id, group, preview = null) {
    const known = new Set(renderer.info.programs);
    showing(id, preview, () => {
      if (renderer.shadowMap.enabled) compileShadows(renderer, scene, camera);
    });
    yield;
    const jobs = shaderJobs(samples(id));
    // 前に頼んだシェーダーが完成してから次を頼む（溜まると、次に頼んだときに描画が止まる）
    const until = performance.now() + READY_SECONDS * 1000;
    const allReady = () => performance.now() > until || renderer.info.programs.every((program) => known.has(program) || program.isReady());
    while (jobs.length) {
      showing(id, preview, () => {
        const count = renderer.info.programs.length;
        while (jobs.length && renderer.info.programs.length < count + COMPILE_PROGRAMS) {
          const { object, toTexture } = jobs.shift();
          compileSample(renderer, scene, camera, object, { toTexture });
        }
      });
      do yield;
      while (!allReady());
    }

    const programs = renderer.info.programs.filter((program) => !known.has(program));
    let started = performance.now();
    for (const program of programs) {
      if (!renderer.info.programs.includes(program)) continue;
      program.getUniforms();
      program.getAttributes();
      if (performance.now() - started < STEP_MS) continue;
      yield;
      started = performance.now();
    }

    const textures = new Set();
    group.traverse((object) => {
      for (const material of [].concat(object.material ?? [])) {
        for (const value of Object.values(material)) {
          if (value?.isTexture && value.image && !value.isRenderTargetTexture && !value.isVideoTexture) textures.add(value);
        }
      }
    });
    for (const texture of textures) {
      renderer.initTexture(texture);
      yield;
    }
  }

  // 毎フレーム、描画の直前に呼ぶ（フックで画面に描かれた物を、続く描画で上書きするため）
  function update(dt) {
    const current = currentId();
    done.add(current);
    if (running) {
      try {
        // 先に入ったエリアの準備は要らない
        if (running.id === current) running.steps.return();
        if (running.steps.next().done) running = null;
      } catch (error) {
        running = null;
        console.warn('Area warm-up failed', error);
      }
      return;
    }
    clock += dt;
    if (clock < START_SECONDS || busy()) return;
    const next = areas.entries().find(([id, area]) => (area.group || area.preview) && !done.has(id));
    if (!next) return;
    done.add(next[0]);
    running = { id: next[0], steps: warm(...next) };
  }
  return { update };
}
