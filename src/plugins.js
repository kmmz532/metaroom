// プラグインの登録と、プラグインから metaroom の機能に処理を登録する口（context）
// DOM や three.js に依存しない部分だけをここに置く

// 登録した項目の一覧。add は登録を取り消す関数を返す
export function createRegistry() {
  const items = new Set();
  return {
    add(item) {
      items.add(item);
      return () => items.delete(item);
    },
    list: () => [...items]
  };
}

// 通知（frame・avatar-change など）を受け取る仕組み
export function createEvents() {
  const listeners = new Map();
  return {
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(listener);
      return () => listeners.get(event)?.delete(listener);
    },
    emit(event, ...args) {
      for (const listener of listeners.get(event) || []) listener(...args);
    }
  };
}

// 移動・姿勢の変更・ダイアログなどを止める条件。種類ごとに、どれか1つでも真なら止める
export function createBlockers() {
  const byKind = new Map();
  return {
    add(kind, condition) {
      if (!byKind.has(kind)) byKind.set(kind, new Set());
      byKind.get(kind).add(condition);
      return () => byKind.get(kind)?.delete(condition);
    },
    isBlocked: (kind) => [...(byKind.get(kind) || [])].some((condition) => condition())
  };
}

// マルチプレイで共有する状態。key ごとに read（送る値）・apply（受け取った値）・validate（検証）を持つ
export function createSharedStates() {
  const states = new Map();
  return {
    define(key, { read, apply, validate = () => true }) {
      if (states.has(key)) throw new Error(`共有状態 ${key} はすでに定義されています`);
      states.set(key, { read, apply, validate });
      return () => states.delete(key);
    },
    get: (key) => states.get(key),
    keys: () => [...states.keys()]
  };
}

// プラグインに渡す context を作る。services には、コアが用意した機能（scene・dialog など）を渡す
export function createPluginHost(services = {}) {
  const events = createEvents();
  const host = {
    events,
    actions: createRegistry(),
    colliders: createRegistry(),
    blockers: createBlockers(),
    shared: createSharedStates(),
    menu: createMenuRegistry(),
    settings: createRegistry(),
    plugins: new Map()
  };
  const context = {
    ...services,
    on: events.on,
    actions: { add: host.actions.add },
    colliders: { add: host.colliders.add },
    blockers: { add: host.blockers.add },
    shared: { define: host.shared.define },
    menu: { add: host.menu.add },
    settings: { addSection: host.settings.add }
  };
  // プラグインを順に登録する。同じ id は2回登録できない
  host.use = (plugin) => {
    if (!plugin?.id || typeof plugin.setup !== 'function') throw new Error('プラグインには id と setup が必要です');
    if (host.plugins.has(plugin.id)) throw new Error(`プラグイン ${plugin.id} はすでに登録されています`);
    host.plugins.set(plugin.id, plugin.setup(context) ?? {});
    return host;
  };
  return host;
}

// アクションメニューの項目。group（tools など）ごとに並べる
function createMenuRegistry() {
  const groups = new Map();
  return {
    add(group, item) {
      if (!groups.has(group)) groups.set(group, createRegistry());
      return groups.get(group).add(item);
    },
    list: (group) => groups.get(group)?.list() || []
  };
}
