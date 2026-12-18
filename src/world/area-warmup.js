// まだ表示していないエリアの準備。初めて見えた瞬間に描画が止まらないよう、シェーダーのコンパイルと
// テクスチャの GPU 転送を、今いるエリアにいる間に1フレームずつ済ませる。
// 対象は、登録先 area の値に group を持つエリア。area.prepare()（省略可。Promise を返せる）は最初に呼び、完了を待つ
// （素材を後から差し替えるとシェーダーを作り直すため、差し替える素材の読み込みに使う）
import * as THREE from 'three';
import { compileShadows, resetLights } from '../shader-warmup.js';

const START_SECONDS = 3; // 起動の処理と重ならないよう、始めるまでに空ける時間
const READY_SECONDS = 20; // コンパイルを待つ時間の上限
const STEP_MS = 4; // 1フレームで続けて処理する時間の目安

// options
//   areas: 登録先 area / currentId(): 今いるエリア / busy(): エリアを移る途中か
//   wrap(draw): 実際の描画と同じフックで包んだ関数を返す（影などのライトの設定もシェーダーの一部のため）
export function createAreaWarmup({ renderer, scene, camera, areas, currentId, busy = () => false, wrap = (draw) => draw }) {
  const done = new Set();
  let clock = 0;
  let running = null;
  let offscreen = null;

  // エリアだけを表示した状態で draw を呼ぶ（ライトの数もシェーダーの一部のため）
  function showing(id, draw) {
    const groups = areas.entries().filter(([, area]) => area.group);
    const visible = groups.map(([, area]) => area.group.visible);
    const restore = () => groups.forEach(([, area], i) => (area.group.visible = visible[i]));
    try {
      for (const [other, area] of groups) area.group.visible = other === id;
      wrap(draw)();
    } finally {
      restore();
    }
    wrap(() => resetLights(renderer, scene, camera))();
  }

  function* warm(id, area) {
    let ready = !area.prepare;
    if (area.prepare) {
      Promise.resolve()
        .then(() => area.prepare())
        .catch((error) => console.warn('Area preparation failed', id, error))
        .then(() => (ready = true));
    }
    while (!ready) yield;

    const known = new Set(renderer.info.programs);
    showing(id, () => {
      renderer.compile(scene, camera);
      if (renderer.shadowMap.enabled) compileShadows(renderer, scene, camera);
    });
    yield;
    // 鏡・水面・写真はテクスチャへ描き、画面とは色の出力が違うため、別のシェーダーになる
    offscreen ??= new THREE.WebGLRenderTarget(1, 1);
    showing(id, () => {
      const target = renderer.getRenderTarget();
      renderer.setRenderTarget(offscreen);
      try {
        renderer.compile(scene, camera);
      } finally {
        renderer.setRenderTarget(target);
      }
    });
    yield;

    const programs = renderer.info.programs.filter((program) => !known.has(program));
    const until = performance.now() + READY_SECONDS * 1000;
    while (performance.now() < until && programs.some((program) => !program.isReady())) yield;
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
    area.group.traverse((object) => {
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
    done.add(currentId());
    if (running) {
      try {
        if (running.next().done) running = null;
      } catch (error) {
        running = null;
        console.warn('Area warm-up failed', error);
      }
      return;
    }
    clock += dt;
    if (clock < START_SECONDS || busy()) return;
    const next = areas.entries().find(([id, area]) => area.group && !done.has(id));
    if (!next) return;
    done.add(next[0]);
    running = warm(...next);
  }
  return { update };
}
