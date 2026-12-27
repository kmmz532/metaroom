// まだ表示していない部屋の準備。初めて見えた瞬間に描画が止まらないよう、シェーダーのコンパイルと
// テクスチャの GPU 転送を、今いる部屋にいる間に1フレームずつ済ませる。
// 対象は、登録先 room の値に group を持つ部屋。room.prepare()（省略可。Promise を返せる）は最初に呼び、完了を待つ
// （素材を後から差し替えるとシェーダーを作り直すため、差し替える素材の読み込みに使う）
// 入るまで中身を作らない部屋は、group の代わりに room.preview() で見本を返す（Promise でもよい）。
//   { group, show(draw), dispose() }
//     group: 見本のグループ（シーンに入れておく） / show(draw): 部屋にいるときのライトや霧にして draw を呼び、元に戻す
//     dispose(): 準備が終わったとき、または先にその部屋へ入ったときに呼ぶ
import { compileSample, drawInBackground, settleSteps, shaderJobs, shaderSamples } from '../shader-readiness.js';
import { buildRoom, prepareRoom } from './area-build.js';
import { compileShadows, resetLights } from '../shader-warmup.js';

const START_SECONDS = 8; // 初期表示・素材読み込みの直後は避ける
const READY_SECONDS = 20; // コンパイルを待つ時間の上限
const LOAD_SECONDS = 20; // 素材の読み込みを待つ時間の上限。応答がなければ、その部屋を後にして次へ進む
const COMPILE_PROGRAMS = 1; // 1フレームで作り始めるシェーダーは1つまで
const STEP_MS = 2; // 起動中の描画を優先し、1フレームの準備時間を短くする

// options
//   rooms: 登録先 room / currentId(): 今いる部屋
//   neighbors(id): 近隣部屋 ID（null/undefined なら登録順、空配列なら先読み対象なし）
//   busy(): 部屋を移る途中など、準備を休むときか / wrap(draw): 実際の描画と同じフックで包む
export function createRoomWarmup({ renderer, scene, camera, rooms, currentId, neighbors = null, busy = () => false, wrap = (draw) => draw, now = () => performance.now() }) {
  const done = new Set();
  let clock = 0;
  let running = null;
  let disposed = false;

  // 部屋だけを表示した状態で draw を呼ぶ（ライトの数もシェーダーの一部のため）
  function showing(id, preview, draw) {
    const groups = rooms.entries().filter(([, room]) => room.group);
    const visible = groups.map(([, room]) => room.group.visible);
    drawInBackground(() => {
      try {
        for (const [other, room] of groups) room.group.visible = other === id;
        const run = () => wrap(draw)();
        if (preview?.show) preview.show(run);
        else run();
      } finally {
        groups.forEach(([, room], i) => (room.group.visible = visible[i]));
      }
      wrap(() => resetLights(renderer, scene, camera))();
    });
  }

  // 部屋を表示している間に描く物
  function samples(id) {
    const others = new Set(rooms.entries().filter(([other, room]) => room.group && other !== id).map(([, room]) => room.group));
    return shaderSamples(scene, (object) => others.has(object));
  }

  // Promise の完了を、フレームごとに確かめながら待つ
  function* settled(id, load) {
    let result;
    let failure = null;
    let failed = false;
    let ready = false;
    Promise.resolve()
      .then(load)
      .then((value) => (result = value))
      .catch((error) => { failed = true; failure = error; })
      .then(() => (ready = true));
    const until = now() + LOAD_SECONDS * 1000;
    while (!ready) {
      if (now() >= until) throw new Error(`Room ${id} did not respond`);
      yield;
    }
    if (failed) throw failure;
    return result;
  }

  function* warm(id, room) {
    while (!buildRoom(room, STEP_MS)) yield;
    const until = now() + LOAD_SECONDS * 1000;
    while (!prepareRoom(room) && now() < until) yield;
    if (room.group) return yield* warmGroup(id, room.group);
    // 見本を作っている間に打ち切られても片付ける
    let stopped = false;
    let preview = null;
    try {
      yield* settled(id, async () => {
        const made = await room.preview();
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
        // 準備済みの物が続くと何度も調べることになるため、時間でも区切る
        const end = performance.now() + STEP_MS;
        do {
          const { object, toTexture } = jobs.shift();
          compileSample(renderer, scene, camera, object, { toTexture });
        } while (jobs.length && renderer.info.programs.length < count + COMPILE_PROGRAMS && performance.now() < end);
      });
      do yield;
      while (!allReady());
    }

    const programs = renderer.info.programs.filter((program) => !known.has(program));
    const objects = [];
    group.traverse((object) => objects.push(object));
    let started = performance.now();
    for (const step of settleSteps(renderer, programs, objects)) {
      if (step === 'wait' && performance.now() > until) return;
      if (step !== 'wait' && performance.now() - started < STEP_MS) continue;
      yield;
      started = performance.now();
    }
  }

  // 近隣の候補がある場合はその順を優先する。接続情報がない環境では従来の登録順を保つ。
  function nextRoom(current) {
    const available = new Map(
      rooms.entries().filter(([id, room]) => (room.group || room.preview) && !done.has(id))
    );
    let nearby;
    try {
      nearby = neighbors?.(current);
    } catch (error) {
      console.warn('Room priority lookup failed', error);
      return null;
    }
    if (nearby == null) return available.entries().next().value ?? null;
    for (const id of nearby) {
      if (available.has(id)) return [id, available.get(id)];
    }
    return null;
  }

  // 毎フレーム、描画の直前に呼ぶ（フックで画面に描かれた物を、続く描画で上書きするため）
  function update(dt) {
    if (disposed) return;
    const current = currentId();
    done.add(current);
    // 画面に出す物の準備と重ねない
    if (busy()) return;
    if (running) {
      // 先に入った部屋の準備は要らない。中断した部屋は完了扱いにせず、
      // 後で再び近隣候補になったときに準備できるようにする。
      if (running.id === current) {
        try {
          running.steps.return();
        } catch (error) {
          console.warn('Room warm-up cancellation failed', error);
        }
        running = null;
        return;
      }
      const active = running;
      try {
        if (active.steps.next().done) {
          done.add(active.id);
          running = null;
        }
      } catch (error) {
        running = null;
        done.add(active.id); // 同じ部屋を繰り返さず、次の部屋へ進む
        console.warn('Room warm-up failed', error);
      }
      return;
    }
    clock += dt;
    if (clock < START_SECONDS) return;
    const next = nextRoom(current);
    if (!next) return;
    running = { id: next[0], steps: warm(...next) };
  }
  // 準備の途中の部屋を打ち切り、すべての部屋を準備前に戻す。Context の復帰後は、作ったシェーダーが失われているため呼ぶ
  function restart() {
    if (running) {
      try {
        running.steps.return();
      } catch (error) {
        console.warn('Room warm-up cancellation failed', error);
      }
      running = null;
    }
    done.clear();
  }
  function dispose() {
    if (disposed) return false;
    disposed = true;
    restart();
    return true;
  }

  return { update, restart, dispose };
}
