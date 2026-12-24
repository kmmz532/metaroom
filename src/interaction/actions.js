// 近くで実行できる操作（アクション）を1つ選ぶ。DOM と three.js に依存しない
// 操作は登録先 interactable に { action(), stage? } で登録する。action() はそのときの操作を返す。
// 1つの登録で複数の操作を出す場合は配列を返してもよい。操作の形は次のとおり。
//   { target, interactionBounds?, margin?, reach?, verb, name?, run, available?, opensUi?, approach?, approachRange?, approachTarget?, approachStopDistance?, occlusion? }
//   target: 位置（x と z、x と wz、position、getWorldPosition() を持つ物）
//   margin: 物の大きさの分だけ距離を縮める値 / reach: 届く距離（省略すると既定の届く距離）
//   approach: false なら自動接近しない / approachRange: 自動接近を始める最大距離（プレイヤー操作の既定 2.5 m）
//   approachTarget: 近づく立ち位置（位置または (playerPosition, action) => 位置）。省略すると target
//   approachStopDistance: approachTarget から止まる距離（既定 0.2 m）
//   occlusion: false は意図的な非物理操作で遮蔽条件を無効にする（プレイヤーの操作判定）
// stage は判定の順番を表す。
//   省略: 直接届く操作を自動接近より優先し、同じ区分では距離・視線で選ぶ
//   first: 手の届く距離にあれば、ほかの操作より優先する。離れているときは、省略した場合と同じく自動接近の候補とする
//   fallback: 同じ直接操作/自動接近の区分に通常操作がなければ選ぶ
//   last: 自動接近を含めて、ほかに選べる操作がなければ選ぶ
//   override: reach の距離にいれば、近くのほかの物より優先する
//
// options
//   registries: プラグインのホストの registries
//   distanceTo(target, action): プレイヤーから target までの距離
//   reach: 既定の届く距離。関数でもよい（座っている間は短くするなど）
//   accept(action): 候補にするかを返す（省略可）。座っている間に使えない操作を除くなど
//   facing(target): 省略可。向いている方向と target の方向がなす角の余弦（-1〜1）。距離が同じくらいなら、向いている方の操作を選ぶ
//   hooks: 省略可。判定のフック action:find が false を返すと操作を選ばない。
//          書き換えのフック action:select（選んだ操作, 届く操作の一覧）で、選んだ操作を差し替えられる
const FACING_PENALTY = 1.5;

export function createActionFinder({ registries, distanceTo, reach = 1, approachRange = 0, accept = () => true, facing, hooks }) {
  const reachOf = () => (typeof reach === 'function' ? reach() : reach);
  // 直接操作・自動接近の候補を [登録, 操作, 距離] の組で返す。
  // 毎フレーム呼ぶため、使えるかの判定（フックを含む）より先に、距離で絞る
  function candidates(defaultReach, registry) {
    const list = [];
    for (const registration of registry.registrations()) {
      const { id, value: entry } = registration;
      const result = entry.action?.();
      for (const action of Array.isArray(result) ? result : [result]) {
        if (!action) continue;
        const limit = action.reach ?? defaultReach;
        // stage: first は、位置を持たない操作も候補にする
        let distance = entry.stage === 'first' && !action.target ? 0 : distanceTo(action.target, action);
        if (!Number.isFinite(distance)) continue;
        if (entry.stage === 'override') {
          if (distance > limit) continue;
        } else {
          distance -= action.margin ?? 0;
          // 手の届く距離ならそのまま実行し、それより遠くても approachRange 内なら候補にする。
          // approach: false は、離れた位置から自動接近しない操作。
          const approachLimit = action.approachRange ?? approachRange;
          if (distance > limit && (action.approach === false || distance > approachLimit)) continue;
        }
        if (action.available?.() === false || !accept(action)) continue;
        list.push({ id, registration, entry, action, distance, direct: distance <= limit });
      }
    }
    return list;
  }
  function findSelection() {
    if (hooks && !hooks.check('action:find')) return null;
    const defaultReach = reachOf();
    const registry = registries.of('interactable');
    const list = candidates(defaultReach, registry);
    const staged = (stage) => list.find(({ entry, direct }) => direct && entry.stage === stage);
    let best = staged('first') ?? staged('override') ?? null;
    if (!best) {
      let bestRank = Infinity;
      let nearest = Number.POSITIVE_INFINITY;
      // Direct ordinary → direct fallback → approach ordinary → approach fallback → last.
      // Facing only ranks candidates in the same group; it cannot promote a distant action.
      for (const candidate of list) {
        const { entry, action, distance, direct } = candidate;
        const rank = entry.stage === 'last' ? 4 : (direct ? 0 : 2) + (entry.stage === 'fallback' ? 1 : 0);
        if (rank > bestRank) continue;
        const score = facing ? distance + ((1 - facing(action.target, action)) / 2) * FACING_PENALTY : distance;
        if (rank < bestRank || score < nearest) {
          best = candidate;
          bestRank = rank;
          nearest = score;
        }
      }
    }
    const preferred = best?.action ?? null;
    const selected = hooks ? hooks.applyFilters('action:select', preferred, list.map(({ entry, action, distance }) => [entry, action, distance])) : preferred;
    // A replacement action still has to satisfy the same eligibility checks.
    if (!selected || (selected !== preferred && (selected.available?.() === false || !accept(selected)))) return null;
    const source = list.find(candidate => candidate.action === selected) ?? best;
    const isCurrent = () => !source || (registries.has('interactable') &&
      registries.of('interactable') === registry && registry.registration(source.id) === source.registration);
    return isCurrent() ? { action: selected, registered: Boolean(source), isCurrent } : null;
  }
  return { find: () => findSelection()?.action ?? null, findSelection };
}

// action() が毎回新しい物を返しても、対象の位置と文言が同じなら同じ操作とみなす
// （位置を毎回作り直す登録でも、案内を毎フレーム描き直さないため）
const samePlace = (a, b) => {
  if (a === b) return true;
  if (!a || !b) return false;
  const pa = a.position ?? a, pb = b.position ?? b;
  const az = pa.wz ?? pa.z, bz = pb.wz ?? pb.z;
  return Number.isFinite(pa.x) && Number.isFinite(az) && pa.x === pb.x && az === bz;
};
const sameAction = (a, b) =>
  a === b || Boolean(a && b && samePlace(a.target, b.target) && a.verb === b.verb && a.name === b.name);

// 操作の選択と実行をまとめる。update() を毎フレーム呼び、変わったときに onChange(操作または null) を呼ぶ。
// canAct() が false の間は操作を選ばない（ダイアログを開いている間など）
export function createActions({ canAct = () => true, onChange, ...options }) {
  const finder = createActionFinder(options);
  let current = null;
  return {
    find: finder.find,
    findSelection: finder.findSelection,
    get current() {
      return current;
    },
    update() {
      const next = canAct() ? finder.find() : null;
      const changed = !sameAction(next, current);
      current = next;
      if (changed) onChange?.(current);
      return current;
    },
    // 今選べる操作を実行する。実行した操作を返す
    run() {
      if (!canAct()) return null;
      const action = finder.find();
      action?.run();
      return action;
    }
  };
}
