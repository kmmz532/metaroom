// プラグインの一覧を、依存するプラグイン（requires と、一覧にある optional）が先になる順に並べる。循環していれば例外とする。
// ビルド時（vite/plugins.js）と実行時（plugins.js の loadPlugins）の両方で使う
//   infoOf(item): { id, name?, requires?, optional? } を返す
export function orderPlugins(list, infoOf = (item) => item) {
  const byId = new Map();
  for (const item of list) {
    const id = infoOf(item).id ?? infoOf(item).name;
    if (!id) throw new Error('プラグインには id（または name）が必要です');
    if (byId.has(id)) throw new Error(`プラグインの id が重複しています: ${id}`);
    byId.set(id, item);
  }
  const order = [];
  const state = new Map();
  const visit = (id, path) => {
    const item = byId.get(id);
    if (!item || state.get(id) === 'done') return;
    if (state.get(id) === 'visiting') throw new Error(`プラグインの依存が循環しています: ${[...path, id].join(' → ')}`);
    state.set(id, 'visiting');
    const { requires = [], optional = [] } = infoOf(item);
    for (const other of [...requires, ...optional]) visit(other, [...path, id]);
    state.set(id, 'done');
    order.push(item);
  };
  for (const id of byId.keys()) visit(id, []);
  return order;
}
