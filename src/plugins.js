// プラグインの登録と、プラグインから metaroom の機能に処理を登録する口（context）
// DOM や three.js に依存しない部分だけをここに置く。API の一覧は docs/plugin-api.md を参照

import { orderPlugins } from './plugin-order.js';
import { checkManifest } from './plugin-manifest.js';
import { auditColliderHeights } from './world/placement.js';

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

// ID 付きの登録先（エモート・コマンド・キー操作など）。同じ ID は2回登録できない
export function createKeyedRegistry({ validate } = {}) {
  const items = new Map();
  return {
    register(id, value) {
      if (typeof id !== 'string' || !id) throw new Error('登録には ID が必要です');
      if (items.has(id)) throw new Error(`${id} はすでに登録されています`);
      validate?.(value, id);
      // Identity belongs to the registration, not the registered value.
      const registration = Object.freeze({ id, value });
      items.set(id, registration);
      return () => {
        if (items.get(id) !== registration) return false;
        return items.delete(id);
      };
    },
    get: (id) => items.get(id)?.value,
    registration: (id) => items.get(id),
    registrations: () => [...items.values()],
    has: (id) => items.has(id),
    entries: () => Array.from(items, ([id, registration]) => [id, registration.value]),
    values: () => Array.from(items.values(), registration => registration.value)
  };
}

// 優先度順に並べた処理の一覧。priority が小さいものから呼ぶ。同じ優先度は登録順
function createOrderedList() {
  let items = [];
  return {
    add(fn, priority = 0, metadata = {}) {
      const item = { fn, priority, ...metadata };
      const index = items.findIndex((other) => other.priority > priority);
      items = index < 0 ? [...items, item] : [...items.slice(0, index), item, ...items.slice(index)];
      return () => {
        items = items.filter((other) => other !== item);
      };
    },
    // 呼んでいる途中で登録や取り消しがあっても、呼び始めた時点の一覧を使う
    snapshot: () => items
  };
}

// フック。3種類ある
// - on / emit: 通知。戻り値は使わない（frame など）
// - filter / applyFilters: 値を順に渡して書き換える（移動速度・メニューの項目など）
// - guard / check: 処理の前に呼び、どれか1つでも false を返せば取りやめる（着席・家具の移動など）
export function createHooks() {
  const kinds = { on: new Map(), filter: new Map(), guard: new Map() };
  const listOf = (kind, name) => {
    if (!kinds[kind].has(name)) kinds[kind].set(name, createOrderedList());
    return kinds[kind].get(name);
  };
  const items = (kind, name) => kinds[kind].get(name)?.snapshot() || [];
  const activityErrors = new WeakSet();
  let disposed = false;
  const noop = () => false;
  const continuousListeners = (name) => {
    if (disposed) return [];
    return items('on', name).flatMap(({ active, owner }) => {
      if (typeof active !== 'function')
        return [{ owner: owner || 'core', legacy: true }];
      try {
        return active() !== false ? [{ owner: owner || 'core', legacy: false }] : [];
      } catch (error) {
        if (!activityErrors.has(active)) {
          activityErrors.add(active);
          console.error(`Hook activity predicate failed for "${name}"`, error);
        }
        // Fail safe: a broken predicate must not freeze a live feature.
        return [{ owner: owner || 'core', legacy: false, error: true }];
      }
    });
  };
  return {
    on(name, fn, { priority = 0, once = false, active, owner = null } = {}) {
      if (disposed) return noop;
      if (active !== undefined && typeof active !== 'function')
        throw new TypeError('Hook activity predicate must be a function');
      let off = null;
      const handler = once
        ? (...args) => {
            off();
            return fn(...args);
          }
        : fn;
      off = listOf('on', name).add(handler, priority, { active, owner });
      return off;
    },
    emit(name, ...args) {
      if (disposed) return;
      for (const { fn } of items('on', name)) fn(...args);
    },
    // A missing predicate is a legacy listener and must keep the loop alive.
    // Expose the owner so diagnostics can identify the plugin blocking idle.
    continuousListeners,
    needsContinuous(name) {
      return continuousListeners(name).length > 0;
    },
    filter: (name, fn, { priority = 0 } = {}) => disposed ? noop : listOf('filter', name).add(fn, priority),
    applyFilters(name, value, ...args) {
      if (disposed) return value;
      let result = value;
      for (const { fn } of items('filter', name)) result = fn(result, ...args);
      return result;
    },
    guard: (name, fn, { priority = 0 } = {}) => disposed ? noop : listOf('guard', name).add(fn, priority),
    check: (name, ...args) => disposed || items('guard', name).every(({ fn }) => fn(...args) !== false),
    dispose() {
      if (disposed) return false;
      disposed = true;
      for (const kind of Object.values(kinds)) kind.clear();
      return true;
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
    // spec: { read, apply, validate?, accept?, equal? }（equal は値が変わったかの比較。既定は Object.is。
    // accept はホストから届いた値の検証。既定は validate）
    define(key, spec) {
      if (states.has(key)) throw new Error(`共有状態 ${key} はすでに定義されています`);
      states.set(key, { validate: () => true, ...spec });
      return () => states.delete(key);
    },
    get: (key) => states.get(key),
    keys: () => [...states.keys()]
  };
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

// コアが用意する登録先の種類。プラグインは defineRegistry で種類を追加できる
export const CORE_REGISTRIES = [
  'emote',
  'avatar-action',
  'area',
  'asset',
  'shader',
  'command',
  'keybind',
  'setting',
  'interactable',
  'lang',
  'movement',
  // 物と部屋（createObjects より前に読み込むプラグインも、物の種類と性質を登録できるようにする）
  'object-type',
  'object-trait',
  'object',
  'room'
];

// 登録先の種類ごとの一覧。登録と取り消しは registry:<種類> のフックで通知する
export function createRegistries(hooks = createHooks()) {
  const types = new Map();
  const api = {
    define(type, options) {
      if (types.has(type)) throw new Error(`登録先 ${type} はすでにあります`);
      const registry = createKeyedRegistry(options);
      types.set(type, registry);
      return () => {
        if (types.get(type) === registry) types.delete(type);
      };
    },
    of(type) {
      const registry = types.get(type);
      if (!registry) throw new Error(`登録先 ${type} はありません`);
      return registry;
    },
    has: (type) => types.has(type),
    types: () => [...types.keys()],
    register(type, id, value) {
      const registry = api.of(type);
      const unregister = registry.register(id, value);
      const registration = registry.registration(id);
      // 通知を受けた処理（物を置くなど）が失敗したら、登録も取り消す
      try {
        hooks.emit(`registry:${type}`, { action: 'add', id, value, registration });
      } catch (error) {
        unregister();
        throw error;
      }
      return () => {
        if (unregister() && types.get(type) === registry)
          hooks.emit(`registry:${type}`, { action: 'remove', id, value, registration });
      };
    }
  };
  for (const type of CORE_REGISTRIES) api.define(type);
  return api;
}

// 取り消しの処理を、登録と逆の順にすべて呼ぶ。途中で失敗しても残りを呼び、最初の例外を返す
export function runDisposers(disposers) {
  let failure = null;
  for (const off of disposers.splice(0).reverse()) {
    try {
      off();
    } catch (error) {
      failure ??= { error };
    }
  }
  return failure;
}

// プラグインを管理する。services には、コアが用意した機能（scene・dialog など）を渡す。
// プラグインは { id, requires?, setup(context, options) } の形。setup の戻り値（API）は host.plugins に保持し、
// ほかのプラグインからは context.plugin(id) で使う
export function createPluginHost(services = {}) {
  const hooks = createHooks();
  const registries = createRegistries(hooks);
  const host = {
    hooks,
    events: { on: hooks.on, emit: hooks.emit },
    registries,
    actions: createRegistry(),
    colliders: createRegistry(),
    blockers: createBlockers(),
    shared: createSharedStates(),
    menu: createMenuRegistry(),
    settings: createRegistry(),
    plugins: new Map()
  };
  const records = new Map(); // プラグインの id → { requires, disposers }
  const pending = [];
  let disposed = false;

  const createContext = (id) => {
    const record = records.get(id);
    const { disposers } = record;
    // 登録を取り消す関数を記録し、プラグインを外すときにまとめて呼ぶ
    const track =
      (fn) =>
      (...args) => {
        const off = fn(...args);
        if (typeof off === 'function') {
          if (record.unloading || records.get(id) !== record) {
            off();
            return off;
          }
          for (let i = disposers.length - 1; i >= 0; i--)
            if (disposers[i].active === false) disposers.splice(i, 1);
          disposers.push(off);
        }
        return off;
      };
    // 計測するとき（?debug）は、フックの処理をプラグインごとに測る。render:frame は描く関数を包むだけのため除く
    const timed = (add) => (name, fn, options) =>
      add(name, services.measure && name !== 'render:frame' ? services.measure(id, fn) : fn, {
        ...options,
        owner: id
      });
    // services は後から追加されることがある（createPlayer の player など）ため、コピーせずに参照する
    return Object.assign(Object.create(services), {
      id,
      // Rendering activity is owned by the host. A plugin's continuous lease is
      // automatically released when the plugin is unloaded.
      ...(typeof services.keepRendering === 'function' ? { keepRendering: track(services.keepRendering) } : {}),
      ...(typeof services.invalidate === 'function' ? { invalidate: services.invalidate } : {}),
      ...(typeof services.scheduleAt === 'function' ? { scheduleAt: track(services.scheduleAt) } : {}),
      ...(typeof services.scheduleIn === 'function' ? { scheduleIn: track(services.scheduleIn) } : {}),
      hooks: {
        on: track(timed(hooks.on)),
        emit: hooks.emit,
        filter: track(timed(hooks.filter)),
        applyFilters: hooks.applyFilters,
        guard: track(timed(hooks.guard)),
        check: hooks.check
      },
      on: track(timed(hooks.on)),
      emit: hooks.emit,
      register: track(registries.register),
      registry: (type) => {
        const { get, has, entries, values } = registries.of(type);
        return { get, has, entries, values };
      },
      defineRegistry: track(registries.define),
      // optional: true なら、読み込まれていないときに例外ではなく undefined を返す（任意の依存）
      plugin: (other, { optional = false } = {}) => {
        if (host.plugins.has(other)) return host.plugins.get(other);
        if (optional) return undefined;
        throw new Error(`プラグイン ${other} は読み込まれていません`);
      },
      onDispose: (fn) => {
        if (record.unloading || records.get(id) !== record) {
          fn();
          return false;
        }
        disposers.push(fn);
        return true;
      },
      // ほかのプラグインを登録する（metaroom のプラグインに、このプラグインの設定を渡して使うときなど）
      // 登録したプラグインは、このプラグインを外すときに一緒に外す
      use: (plugin, options) => {
        if (record.unloading || records.get(id) !== record) return host;
        host.use(plugin, options);
        disposers.push(() => host.unload(plugin.id));
        return host;
      },
      actions: { add: track(host.actions.add) },
      colliders: { add: track(host.colliders.add) },
      blockers: { add: track(host.blockers.add) },
      shared: { define: track(host.shared.define), get: host.shared.get, keys: host.shared.keys },
      menu: { add: track(host.menu.add) },
      settings: { addSection: track(host.settings.add) }
    });
  };

  // プラグインを登録する。同じ id は2回登録できない。requires のプラグインは先に登録しておく
  host.use = (plugin, options = {}) => {
    if (disposed) throw new Error('Cannot register a plugin on a disposed host');
    if (!plugin?.id || typeof plugin.setup !== 'function') throw new Error('プラグインには id と setup が必要です');
    const { id, requires = [] } = plugin;
    if (host.plugins.has(id)) throw new Error(`プラグイン ${id} はすでに登録されています`);
    const missing = requires.filter((other) => !host.plugins.has(other));
    if (missing.length) throw new Error(`プラグイン ${id} には ${missing.join('・')} が必要です`);
    // Manifest があるプラグインは、setup を実行する前に適合を検査する（V2-09）
    if (plugin.manifest) {
      const { ok, problems } = checkManifest(plugin.manifest, { pluginIds: [...host.plugins.keys()] });
      if (plugin.manifest.id !== id) problems.push('manifest-id-mismatch');
      if (!ok || problems.length)
        throw new Error(`プラグイン ${id} の Manifest が適合しません: ${problems.join('・')}`);
    }
    const record = { requires, disposers: [], manifest: plugin.manifest ?? null, unloading: false };
    records.set(id, record);
    // プラグインの言語ファイル（lang）は、登録するときに追加する
    if (plugin.lang) services.addLang?.(plugin.lang);
    // setup に失敗したら、それまでに登録したものを取り消す
    const fail = (error) => {
      runDisposers(record.disposers);
      if (records.get(id) === record) {
        records.delete(id);
        host.plugins.delete(id);
      }
      throw error;
    };
    let result;
    try {
      result = plugin.setup(createContext(id), options);
    } catch (error) {
      fail(error);
    }
    const ready = (api) => {
      // 非同期の setup の途中で外されていたら、その後に登録したものを取り消す
      if (records.get(id) !== record) {
        runDisposers(record.disposers);
        return;
      }
      host.plugins.set(id, api ?? {});
      hooks.emit('plugin:ready', id);
    };
    if (typeof result?.then === 'function') {
      host.plugins.set(id, {});
      pending.push(result.then(ready, fail));
    } else ready(result);
    return host;
  };

  // 登録済みプラグインの診断（V2-09）。Manifest の有無と要求範囲を見える化する
  host.diagnostics = () => [...records].map(([id, record]) => ({
    id,
    requires: [...record.requires],
    manifestVersion: record.manifest?.version ?? null,
    apiRange: record.manifest?.requires?.metaroomApi ?? null,
    registrations: record.disposers.length
  }));

  // 高さ無指定の当たり判定の監査（physics-and-collision.md）。
  // 強制の前に実数を出すための診断で、登録自体は止めない。
  host.colliderHeightAudit = () => auditColliderHeights(host.colliders.list());

  // 非同期の setup がすべて終わるまで待つ
  host.ready = () => Promise.all(pending).then(() => host);

  // プラグインを外し、そのプラグインが登録したものをすべて取り消す
  host.unload = (id) => {
    if (!records.has(id)) return false;
    const dependents = [...records].filter(([, record]) => record.requires.includes(id)).map(([other]) => other);
    if (dependents.length) throw new Error(`${dependents.join('・')} が ${id} を必要としています`);
    const record = records.get(id);
    record.unloading = true;
    const failures = [];
    try {
      hooks.emit('plugin:unload', id);
    } catch (error) {
      failures.push(error);
    }
    const failure = runDisposers(record.disposers);
    if (failure) failures.push(failure.error);
    records.delete(id);
    host.plugins.delete(id);
    if (failures.length) throw new AggregateError(failures, `Plugin ${id} failed to unload cleanly`);
    return true;
  };

  // アプリ終了時は依存元から先に外し、各Pluginの登録・Lease・予約を解放する。
  host.dispose = () => {
    if (disposed) return false;
    disposed = true;
    const failures = [];
    for (const id of [...records.keys()].reverse()) {
      try {
        host.unload(id);
      } catch (error) {
        failures.push(error);
      }
    }
    hooks.dispose();
    if (failures.length) throw new AggregateError(failures, 'One or more plugins failed to unload');
    return true;
  };

  return host;
}

// プラグインをまとめて読み込む。modules は virtual:metaroom-plugins の配列（ビルド時に決めた順。src/vite/plugins.js）か、
// { パス: モジュール }（import.meta.glob('./plugins/*/index.js', { eager: true }) など。この場合は実行時に順を決める）。
// 設定の名前はパスのフォルダー名（plugins/<名前>/index.js）とし、各モジュールの default（プラグインを返す関数）を
// config[名前] のオプションで呼ぶ。config[名前].enabled が false なら読み込まない。
// requires と optional のプラグインを先に host.use する。モジュールが lang を export していれば addLang に渡す。
// 読み込んだプラグインの id の配列を返す
export function loadPlugins(host, modules, { config = {}, addLang } = {}) {
  // 配列（virtual:metaroom-plugins の [{ name, module }]）は、ビルド時に決めた順のまま読み込む
  const ordered = Array.isArray(modules);
  const list = ordered
    ? modules
    : Object.entries(modules).map(([path, module]) => ({ name: path.split('/').at(-2), module }));
  const entries = [];
  for (const { name, module } of list) {
    if (typeof module?.default !== 'function') continue;
    const options = config[name] ?? {};
    if (options.enabled === false) continue;
    entries.push({ plugin: module.default(options), lang: module.lang });
  }
  const useAll = (items) => {
    for (const { plugin, lang } of items) {
      if (!host.plugins.has(plugin.id)) {
        // The Vite module and its default plugin often expose the same language table.
        // Let host.use register that shared table once.
        if (lang && addLang && plugin.lang !== lang) addLang(lang);
        host.use(plugin);
      } else if (lang && addLang) addLang(lang);
    }
    return items.map((entry) => entry.plugin.id);
  };
  if (ordered) return useAll(entries);
  return useAll(orderPlugins(entries, (entry) => entry.plugin));
}
