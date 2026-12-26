// 画面が引っかかったフレームの記録。再発に気づき、原因を絞り込むために使う。
// app.hitches() で一覧を返し、フック frame:hitch（通知）で知らせる。?debug を付けるとコンソールにも出す。
//   { at, gap, work, programs, textures, error? }
//   at: 時刻（ms）/ gap: 前のフレームからの間隔 / work: そのフレームの処理時間
//   programs・textures: 間に増えたシェーダーとテクスチャの数 / error: フレーム内で起きた例外（記録後に再送出）
const WORK_MS = 50;
const GAP_MS = 100;
const LIMIT = 100;

export function createHitchLog({ renderer, onHitch = () => {}, now = () => performance.now() }) {
  const entries = [];
  let last = null;
  let programs = 0;
  let textures = 0;
  return {
    entries: () => [...entries],
    // 1フレームの処理を measure で包む。paced は、描画を意図して間引いているか（間隔を判断に使わない）
    measure(frame, { paced = false } = {}) {
      const start = now();
      let failed = false;
      let failure;
      try {
        frame();
      } catch (error) {
        failed = true;
        failure = error;
      }
      const end = now();
      const gap = last === null ? 0 : start - last;
      last = start;
      const { info } = renderer; // Context の復帰で作り直されるため、毎回読む
      const count = info.programs?.length ?? 0;
      const entry = {
        at: Math.round(start),
        gap: Math.round(gap),
        work: Math.round(end - start),
        programs: count - programs,
        textures: info.memory.textures - textures,
        ...(failed ? { error: { name: failure?.name || 'Error', message: String(failure?.message ?? failure) } } : {})
      };
      programs = count;
      textures = info.memory.textures;
      if (failed || entry.work >= WORK_MS || (!paced && gap >= GAP_MS)) {
        entries.push(entry);
        if (entries.length > LIMIT) entries.shift();
        onHitch(entry);
      }
      if (failed) throw failure;
    },
    // 隠れたタブから戻ったときなど、間隔を引っかかりと数えない
    skip() {
      last = null;
    }
  };
}
