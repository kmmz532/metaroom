// 近くで実行できる操作（アクション）を1つ選ぶ。DOM と three.js に依存しない
// 操作は登録先 interactable に { action(), stage? } で登録する。action() はそのときの操作を返す。
// 1つの登録で複数の操作を出す場合は配列を返してもよい。操作の形は次のとおり。
//   { target, margin?, reach?, verb, name?, run, available?, opensUi? }
//   target: 位置（x と z、または x と wz を持つ物）。margin は物の大きさの分だけ距離を縮める値
//   reach: 届く距離。省略すると既定の届く距離とする
// stage は判定の順番を表す。
//   省略: 届く距離の中で最も近いものを選ぶ。同じ距離なら先に登録したもの
//   first: ほかの操作より先に判定し、あればそれを選ぶ
//   override: reach の距離にいれば、近くのほかの物より優先する
//
// options
//   registries: プラグインのホストの registries
//   distanceTo(target): プレイヤーから target までの距離
//   reach: 既定の届く距離。関数でもよい（座っている間は短くするなど）
//   accept(action): 候補にするかを返す（省略可）。座っている間に使えない操作を除くなど
//   hooks: 省略可。判定のフック action:find が false を返すと操作を選ばない。
//          書き換えのフック action:select（選んだ操作, 候補の一覧）で、選んだ操作を差し替えられる
export function createActionFinder({ registries, distanceTo, reach = 1, accept = () => true, hooks }) {
  const reachOf = () => (typeof reach === 'function' ? reach() : reach);
  // 登録された操作を [登録, 操作] の組で返す。使えない操作は除く
  function candidates() {
    const list = [];
    for (const entry of registries.of('interactable').values()) {
      const result = entry.action?.();
      for (const action of Array.isArray(result) ? result : [result]) {
        if (!action || action.available?.() === false || !accept(action)) continue;
        list.push([entry, action]);
      }
    }
    return list;
  }
  function find() {
    if (hooks && !hooks.check('action:find')) return null;
    const list = candidates();
    let best = list.find(([entry]) => entry.stage === 'first')?.[1] ?? null;
    if (!best) {
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const [entry, action] of list) {
        if (entry.stage) continue;
        const distance = distanceTo(action.target) - (action.margin ?? 0);
        if (distance < (action.reach ?? reachOf()) && distance < bestDistance) {
          bestDistance = distance;
          best = action;
        }
      }
      const override = list.find(
        ([entry, action]) => entry.stage === 'override' && distanceTo(action.target) <= (action.reach ?? reachOf())
      );
      if (override) best = override[1];
    }
    return hooks ? hooks.applyFilters('action:select', best, list) : best;
  }
  return { find, candidates };
}

// action() が毎回新しい物を返しても、対象と文言が同じなら同じ操作とみなす
const sameAction = (a, b) =>
  a === b || Boolean(a && b && a.target === b.target && a.verb === b.verb && a.name === b.name);

// 操作の選択と実行をまとめる。update() を毎フレーム呼び、変わったときに onChange(操作または null) を呼ぶ。
// canAct() が false の間は操作を選ばない（ダイアログを開いている間など）
export function createActions({ canAct = () => true, onChange, ...options }) {
  const finder = createActionFinder(options);
  let current = null;
  return {
    find: finder.find,
    candidates: finder.candidates,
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
