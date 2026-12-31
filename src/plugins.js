// プラグインの登録と、プラグインから metaroom の機能に処理を登録する口（context）
// DOM や three.js に依存しない部分だけをここに置く。API の一覧は docs/plugin-api.md を参照

import { orderPlugins } from './plugin-order.js';
import { checkManifest } from './plugin-manifest.js';
import { hookNamespace, isCoreHookNamespace, isKnownHook } from './hook-names.js';

// Node制作者向け入口（metaroom/plugin-host）から、コード実行前の検査も使えるようにする
export { PLATFORM_API_VERSION, checkManifest, satisfiesApiRange } from './plugin-manifest.js';
export { checkPluginGroup, createPluginGroupManager, resolvePluginGroup } from './plugin-group.js';
export { createPluginUrlLoader, normalizePluginsOption, normalizePluginUrlSpec } from './plugin-url.js';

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
//   append は、一覧（配列）を渡す filter に物を足す専用の登録。登録が多くても、呼ぶたびに写す配列は1つで済む
// - guard / check: 処理の前に呼び、どれか1つでも false を返せば取りやめる（着席・家具の移動など）
export function createHooks() {
  const kinds = { on: new Map(), filter: new Map(), guard: new Map() };
  const warned = new Set();
  // プラグインが宣言したフック名（宣言1回につき1つの Set）
  const declarations = new Set();
  // 名前空間の持ち主がまだ宣言していない名前。宣言されたときに照合する
  const unverified = new Set();
  const isDeclared = (name) => [...declarations].some((names) => names.has(name));
  const isDeclaredNamespace = (name) => {
    const namespace = hookNamespace(name);
    return [...declarations].some((names) => [...names].some((other) => hookNamespace(other) === namespace));
  };
  // 打ち間違いの検出。コアか宣言済みの名前空間にある、一覧にない名前だけを警告する
  const warnUnknown = (name) => {
    if (warned.has(name) || isKnownHook(name) || isDeclared(name)) return;
    if (!isCoreHookNamespace(name) && !isDeclaredNamespace(name)) {
      unverified.add(name);
      return;
    }
    unverified.delete(name);
    warned.add(name);
    console.warn(`Unknown hook "${name}" (check the spelling, or declare it in the plugin's "hooks")`);
  };
  // プラグインのフック名を宣言する。取り消す関数を返す
  const declare = (names) => {
    if (!Array.isArray(names) || names.some((name) => typeof name !== 'string' || !name))
      throw new TypeError('hooks にはフック名（文字列）の配列が必要です');
    const declaration = new Set(names);
    declarations.add(declaration);
    for (const name of [...unverified]) warnUnknown(name);
    return () => declarations.delete(declaration);
  };
  const listOf = (kind, name) => {
    if (!kinds[kind].has(name)) kinds[kind].set(name, createOrderedList());
    return kinds[kind].get(name);
  };
  const items = (kind, name) => kinds[kind].get(name)?.snapshot() || [];
  const activityErrors = new WeakSet();
  // フックの登録・解除の通知先。常時表示のUI（top-bar:buttons）が
  // フックの登録・解除に合わせて即座に描き直すために使う
  const changeListeners = new Set();
  const notifyChange = (kind, name, action) => {
    for (const fn of [...changeListeners]) fn({ kind, name, action });
  };
  // 登録を取り消す関数を包み、解除も通知する（2回呼んでも通知は1回）
  const tracked = (kind, name, off) => {
    let active = true;
    return () => {
      if (!active) return false;
      active = false;
      const result = off();
      notifyChange(kind, name, 'remove');
      return result;
    };
  };
  let measureCore = null;
  let measuredCore = new WeakMap();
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
  // 関数フック（wrap）: 既存メソッドを差し替えて割り込む最後の手段。
  // 公式フックが無い所でも使えるが、内部実装に依存して壊れやすい。
  const wraps = new WeakMap(); // target -> Map(method -> record)
  const wrapRecords = new Set();
  const wrapDisposers = new Set();
  const runEntry = (entry, next, thisArg, args) => {
    const { handler } = entry;
    if (typeof handler === 'function') return handler.call(thisArg, next, ...args);
    let current = args;
    if (handler.before) {
      const changed = handler.before.apply(thisArg, current);
      if (changed === false) return undefined;
      if (Array.isArray(changed)) current = changed;
    }
    const result = next(...current);
    if (handler.after) {
      const changed = handler.after.call(thisArg, result, ...current);
      if (changed !== undefined) return changed;
    }
    return result;
  };
  const wrap = (target, method, handler, { priority = 0 } = {}) => {
    if (disposed) throw new Error('hooks は破棄済みです');
    if (!target || (typeof target !== 'object' && typeof target !== 'function'))
      throw new TypeError('wrap の対象はオブジェクトが必要です');
    if (typeof method !== 'string' && typeof method !== 'symbol')
      throw new TypeError('wrap のメソッド名が必要です');
    const isFn = typeof handler === 'function';
    if (!isFn && (!handler || typeof handler !== 'object'))
      throw new TypeError('wrap の handler は関数か { before, after, replace } が必要です');
    if (!isFn) {
      for (const key of ['before', 'after', 'replace'])
        if (handler[key] !== undefined && typeof handler[key] !== 'function')
          throw new TypeError(`wrap の ${key} は関数が必要です`);
      if (!handler.before && !handler.after && !handler.replace)
        throw new TypeError('wrap の handler には before / after / replace のどれかが必要です');
      if (handler.replace && (handler.before || handler.after))
        throw new TypeError('wrap の replace は before / after と併用できません');
    }
    let byMethod = wraps.get(target);
    if (!byMethod) wraps.set(target, byMethod = new Map());
    let record = byMethod.get(method);
    if (record) {
      if (target[method] !== record.wrapped)
        throw new Error(`wrap 競合: ${String(method)} は外部で差し替えられています`);
    } else {
      const original = target[method];
      if (typeof original !== 'function')
        throw new TypeError(`wrap 対象 ${String(method)} は関数ではありません`);
      const own = Object.getOwnPropertyDescriptor(target, method);
      if (own && !own.writable && !own.configurable)
        throw new TypeError(`wrap 対象 ${String(method)} は差し替えできません`);
      record = { target, method, original, own: own ?? null, entries: [], wrapped: null };
      record.wrapped = function (...args) {
        const entries = [...record.entries].sort((a, b) => a.priority - b.priority || a.seq - b.seq);
        let next = (...a) => record.original.apply(this, a);
        for (let i = entries.length - 1; i >= 0; i--) {
          const entry = entries[i];
          const inner = next;
          next = (...a) => entry.handler?.replace
            ? entry.handler.replace.call(this, inner, ...a)
            : runEntry(entry, inner, this, a);
        }
        return next(...args);
      };
      Object.defineProperty(record.wrapped, 'name', { value: original.name });
      record.wrapped.original = original;
      try {
        target[method] = record.wrapped;
      } catch {
        throw new TypeError(`wrap 対象 ${String(method)} は差し替えできません`);
      }
      if (target[method] !== record.wrapped)
        throw new TypeError(`wrap 対象 ${String(method)} は差し替えできません`);
      byMethod.set(method, record);
      wrapRecords.add(record);
    }
    const entry = { handler, priority, seq: (wrap.seq = (wrap.seq ?? 0) + 1) };
    record.entries.push(entry);
    let active = true;
    const dispose = () => {
      if (!active) return false;
      active = false;
      record.entries = record.entries.filter((e) => e !== entry);
      if (record.entries.length) return true;
      wrapRecords.delete(record);
      byMethod.delete(method);
      if (target[method] !== record.wrapped) {
        console.warn(`wrap 競合: ${String(method)} は外部で差し替えられたため元に戻しません`);
        return false;
      }
      if (record.own) Object.defineProperty(target, method, record.own);
      else delete target[method];
      return true;
    };
    wrapDisposers.add(dispose);
    return dispose;
  };
  return {
    declare,
    wrap,
    on(name, fn, { priority = 0, once = false, active, owner = null } = {}) {
      warnUnknown(name);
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
      off = tracked('on', name, listOf('on', name).add(handler, priority, { active, owner }));
      try {
        notifyChange('on', name, 'add');
      } catch (error) {
        try { off(); } catch { /* 元のエラーを優先する */ }
        throw error;
      }
      return off;
    },
    setMeasure(fn) {
      measureCore = typeof fn === 'function' ? fn : null;
      measuredCore = new WeakMap();
    },
    emit(name, ...args) {
      if (disposed) return;
      for (const entry of items('on', name)) {
        const { fn, owner } = entry;
        if (owner && owner !== 'core') { fn(...args); continue; }
        let byName = measuredCore.get(fn);
        if (!byName) measuredCore.set(fn, byName = new Map());
        let run = byName.get(name);
        if (!run) {
          run = measureCore ? measureCore(owner || 'core', name, fn) : fn;
          byName.set(name, run);
        }
        run(...args);
      }
    },
    // A missing predicate is a legacy listener and must keep the loop alive.
    // Expose the owner so diagnostics can identify the plugin blocking idle.
    continuousListeners,
    needsContinuous(name) {
      return continuousListeners(name).length > 0;
    },
    filter(name, fn, { priority = 0 } = {}) {
      warnUnknown(name);
      if (disposed) return noop;
      const off = tracked('filter', name, listOf('filter', name).add(fn, priority));
      try {
        notifyChange('filter', name, 'add');
      } catch (error) {
        try { off(); } catch { /* 元のエラーを優先する */ }
        throw error;
      }
      return off;
    },
    // 一覧に足す物を登録する。items は配列か、足す物の配列を返す関数（applyFilters の value に続く引数を受け取る。足す物がなければ何も返さない）
    append(name, items, { priority = 0 } = {}) {
      const added = typeof items === 'function' ? items : Array.isArray(items) ? () => items : null;
      if (!added) throw new TypeError('hooks.append には配列か、配列を返す関数が必要です');
      warnUnknown(name);
      if (disposed) return noop;
      const off = tracked('filter', name, listOf('filter', name).add((list, ...args) => [...list, ...(added(...args) ?? [])], priority, { added }));
      try {
        notifyChange('filter', name, 'add');
      } catch (error) {
        try { off(); } catch { /* 元のエラーを優先する */ }
        throw error;
      }
      return off;
    },
    // フックの登録・解除を知らせる。fn({ kind, name, action })。取り消す関数を返す
    onChange(fn) {
      if (typeof fn !== 'function') throw new TypeError('hooks.onChange には関数が必要です');
      if (disposed) return noop;
      changeListeners.add(fn);
      return () => changeListeners.delete(fn);
    },
    applyFilters(name, value, ...args) {
      if (disposed) return value;
      let result = value;
      let copied = false; // result が、ここで写した配列か。渡された配列と、filter が返した配列は書き換えない
      for (const { fn, added } of items('filter', name)) {
        if (!added) {
          result = fn(result, ...args);
          copied = false;
          continue;
        }
        const more = added(...args);
        if (!more?.length) continue;
        if (!copied) result = [...result];
        copied = true;
        for (const item of more) result.push(item);
      }
      return result;
    },
    guard(name, fn, { priority = 0 } = {}) {
      warnUnknown(name);
      if (disposed) return noop;
      const off = tracked('guard', name, listOf('guard', name).add(fn, priority));
      try {
        notifyChange('guard', name, 'add');
      } catch (error) {
        try { off(); } catch { /* 元のエラーを優先する */ }
        throw error;
      }
      return off;
    },
    check: (name, ...args) => disposed || items('guard', name).every(({ fn }) => fn(...args) !== false),
    dispose() {
      if (disposed) return false;
      disposed = true;
      changeListeners.clear();
      for (const dispose of [...wrapDisposers]) dispose();
      wrapDisposers.clear();
      for (const kind of Object.values(kinds)) kind.clear();
      return true;
    }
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
  'asset',
  'shader',
  'command',
  'keybind',
  'setting',
  'interactable',
  'seat',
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

const isSteps = (value) => typeof value?.next === 'function' && typeof value[Symbol.iterator] === 'function';
const STEP_MS = 8; // 続けて組み立てる時間の目安

// *setup を、yield の所で区切って進める。最初の yield までは、すぐに行う。間で画面の更新と入力を受け付ける。
// wanted() が false になったら（途中で外されたら）、残りを行わない
function buildInSteps(steps, wanted) {
  let step = steps.next();
  if (step.done) return step.value;
  const work = (async () => {
    while (!step.done) {
      await new Promise((resolve) => setTimeout(resolve));
      if (!wanted()) {
        steps.return();
        return undefined;
      }
      const until = performance.now() + STEP_MS;
      do step = steps.next();
      while (!step.done && performance.now() < until);
    }
    return step.value;
  })();
  return Object.assign(work, { steps: true });
}

// プラグインを管理する。services には、コアが用意した機能（scene・dialog など）を渡す。
// プラグインは { id, requires?, hooks?, setup(context, options) } の形。setup は、*setup（ジェネレーター）か async でもよい。setup の戻り値（API）は host.plugins に保持し、
// ほかのプラグインからは context.plugin(id) で使う
export function createPluginHost(services = {}, { exclude = [] } = {}) {
  if (!Array.isArray(exclude) || exclude.some((id) => typeof id !== 'string' || !id.trim()))
    throw new Error('createPluginHost: exclude はプラグインid（文字列）の配列で指定してください');
  const excludedPlugins = new Set(exclude.map((id) => id.trim()));
  const hooks = createHooks();
  const registries = createRegistries(hooks);
  const host = {
    hooks,
    events: { on: hooks.on, emit: hooks.emit },
    registries,
    menu: createMenuRegistry(),
    settings: createRegistry(),
    plugins: new Map(),
    // exclude で除外されたプラグインid。登録しようとすると理由付きエラーになる
    excludedPlugins: Object.freeze([...excludedPlugins]),
    isExcluded: (id) => excludedPlugins.has(id)
  };
  const records = new Map(); // プラグインの id → { requires, disposers }
  const pending = [];
  const pendingIds = new Set();
  const builds = new Map(); // 少しずつ組み立てている途中のもの（id → 完了の Promise）
  const pendingById = new Map();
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
      add(name, services.measure && name !== 'render:frame' ? services.measure(id, fn, name) : fn, {
        ...options,
        owner: id
      });
    // servicesのうち公開項目だけをcontextへ出す。内部項目（measure・settingsUi・menuUi）は漏らさない。
    // 後から追加される項目（createPlayer の player など）も見えるよう、値ではなくgetterで参照する
    const INTERNAL_SERVICES = new Set(['measure', 'settingsUi', 'menuUi', 'keepRendering', 'invalidate', 'scheduleAt', 'scheduleIn', 'entities']);
    const publicServices = {};
    const names = new Set(['t', 'addLang', 'assets', 'shaders', 'version', 'ui', 'render', 'input', 'debug', 'player',
      ...Object.keys(services).filter((name) => !INTERNAL_SERVICES.has(name))]);
    for (const name of names) Object.defineProperty(publicServices, name, { enumerable: true, get: () => services[name] });
    return Object.assign(publicServices, {
      id,
      // Rendering activity is owned by the host. A plugin's continuous lease is
      // automatically released when the plugin is unloaded.
      ...(typeof services.keepRendering === 'function' ? { keepRendering: track(services.keepRendering) } : {}),
      ...(typeof services.invalidate === 'function' ? { invalidate: services.invalidate } : {}),
      ...(typeof services.scheduleAt === 'function' ? { scheduleAt: track(services.scheduleAt) } : {}),
      ...(typeof services.scheduleIn === 'function' ? { scheduleIn: track(services.scheduleIn) } : {}),
      // 共有する物（world/entity/）。置いた物は、プラグインを外すときに取り除く
      ...(services.entities ? { entities: Object.create(services.entities, {
        place: { value: track(services.entities.place) }, define: { value: track(services.entities.define) }, point: { value: track(services.entities.point) }
      }) } : {}),
      hooks: {
        on: track(timed(hooks.on)),
        emit: hooks.emit,
        filter: track(timed(hooks.filter)),
        append: track(hooks.append),
        applyFilters: hooks.applyFilters,
        guard: track(timed(hooks.guard)),
        check: hooks.check,
        onChange: track(hooks.onChange),
        wrap: track(hooks.wrap)
      },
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
      menu: {
        add: track(host.menu.add),
        get state() { return services.menuUi?.state; },
        toggle: () => services.menuUi?.toggle(),
        open: () => services.menuUi?.open(),
        close: () => services.menuUi?.close(),
        steer: (x, y) => services.menuUi?.steer(x, y),
        confirm: () => services.menuUi?.confirm()
      },
      settings: { addSection: track(host.settings.add), open: (...a) => services.settingsUi?.open(...a), show: (...a) => services.settingsUi?.show(...a) }
    });
  };

  // プラグインを登録する。同じ id は2回登録できない。requires のプラグインは先に登録しておく
  host.use = (plugin, options = {}) => {
    if (disposed) throw new Error('Cannot register a plugin on a disposed host');
    if (!plugin?.id || typeof plugin.setup !== 'function') throw new Error('プラグインには id と setup が必要です');
    const { id, requires = [] } = plugin;
    if (excludedPlugins.has(id)) throw new Error(`プラグイン ${id} は exclude で除外されています`);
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
    const undeclare = plugin.hooks === undefined ? null : hooks.declare(plugin.hooks);
    const record = { requires, disposers: undeclare ? [undeclare] : [], manifest: plugin.manifest ?? null, unloading: false };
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
      if (isSteps(result)) result = buildInSteps(result, () => records.get(id) === record);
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
      pendingIds.add(id);
      const promise = result.then(ready, fail).finally(() => {
        pendingIds.delete(id);
        if (builds.get(id) === promise) builds.delete(id);
        if (pendingById.get(id) === promise) pendingById.delete(id);
      });
      pendingById.set(id, promise);
      if (result.steps) {
        builds.set(id, promise);
        promise.catch((error) => console.error(`プラグイン ${id} の組み立てに失敗しました`, error));
      }
      pending.push(promise);
    } else ready(result);
    return host;
  };

  // 登録済みプラグインの診断（V2-09）。Manifest の有無と要求範囲を見える化する
  host.diagnostics = () => [...records].map(([id, record]) => ({
    id,
    requires: [...record.requires],
    manifestVersion: record.manifest?.version ?? null,
    apiRange: record.manifest?.requires?.metaroomApi ?? null,
    registrations: record.disposers.length,
    ready: !pendingIds.has(id)
  }));


  // 非同期の setup が終わるまで待つ。id を渡すとそのプラグインだけを待つ
  host.ready = (id) =>
    id === undefined
      ? Promise.all(pending).then(() => host)
      : (pendingById.get(id) ?? Promise.resolve()).then(() => host);

  // *setup で組み立てている途中か。built() は、すべて組み上がる（または失敗する）まで待つ
  Object.defineProperty(host, 'building', { get: () => builds.size > 0 });
  host.built = async () => {
    while (builds.size) await Promise.allSettled([...builds.values()]);
  };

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
    // exclude された既定プラグインは、生成も登録もしない
    if (host.isExcluded?.(name)) continue;
    const plugin = module.default(options);
    if (host.isExcluded?.(plugin.id)) continue;
    entries.push({ plugin, lang: module.lang });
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
