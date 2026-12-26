// 重さの計測。?debug のときだけ createMetaroom が作り、debug プラグインが表示する。
// フレームごとの時間を集め、今いる部屋ごとにまとめる。1秒ごとの値も残す
//   frame(run, { paced }): 1フレームの処理を包む。paced は描画を意図して間引いているか（間隔を統計に入れない）
//   measure(id, fn): プラグインの処理を包み、かかった時間を id ごとに足す（中で呼んだほかのプラグインの分は除く）
//   render(draw): 描画の処理を包む / report(): 貼り付けやすい表 / data(): 保存用の値 / reset()
const FRAMES = 6000; // 部屋ごとに残すフレーム数
const SECONDS = 1800; // 1秒ごとの値を残す数

const round = (value, digits = 1) => (value === null || value === undefined ? null : Number(value.toFixed(digits)));
export function statistics(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (ratio) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1))];
  return { avg: round(values.reduce((a, b) => a + b, 0) / values.length, 2), p50: round(at(0.5), 2), p95: round(at(0.95), 2), max: round(sorted.at(-1), 1) };
}

// GPU の処理時間。対応しない端末では null のまま
function createGpuTimer(gl, onTime) {
  let ext = gl?.getExtension?.('EXT_disjoint_timer_query_webgl2');
  if (!ext) return { supported: false, begin() {}, end() {}, restart() {} };
  let waiting = [];
  let active = null;
  return {
    supported: true,
    begin(target) {
      while (waiting.length) {
        const { query, target: owner } = waiting[0];
        if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) onTime(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6, owner);
        gl.deleteQuery(query);
        waiting.shift();
      }
      // 結果が溜まっている間は測らない
      if (waiting.length > 8) return;
      active = { query: gl.createQuery(), target };
      gl.beginQuery(ext.TIME_ELAPSED_EXT, active.query);
    },
    end() {
      if (!active) return;
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      waiting.push(active);
      active = null;
    },
    // Context の復帰後に呼ぶ。失われた問い合わせの結果は届かない
    restart() {
      ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') ?? ext;
      waiting = [];
      active = null;
    }
  };
}

// 見えている物の内訳。描画呼び出しと三角形の多い順に並べる
export function sceneStatistics(scene, limit = 12) {
  const groups = new Map();
  const total = { meshes: 0, triangles: 0, lights: 0, shadowLights: 0, shadowCasters: 0, transparent: 0 };
  const materials = new Set();
  const visit = (object, owner) => {
    if (!object.visible) return;
    const name = object.name || owner;
    if (object.isLight) {
      total.lights++;
      if (object.castShadow) total.shadowLights++;
    }
    if (object.geometry && object.material) {
      const { index, attributes } = object.geometry;
      const triangles = Math.floor(((index ?? attributes.position)?.count ?? 0) / 3) * (object.isInstancedMesh ? object.count : 1);
      const list = [].concat(object.material);
      for (const material of list) materials.add(material);
      total.meshes += list.length;
      total.triangles += triangles;
      if (object.castShadow) total.shadowCasters++;
      if (list.some((material) => material.transparent)) total.transparent++;
      const key = name || object.geometry.type;
      const entry = groups.get(key) ?? { name: key, meshes: 0, triangles: 0 };
      entry.meshes += list.length;
      entry.triangles += triangles;
      groups.set(key, entry);
    }
    for (const child of object.children) visit(child, name);
  };
  visit(scene, '');
  const top = [...groups.values()].sort((a, b) => b.triangles - a.triangles || b.meshes - a.meshes).slice(0, limit);
  return { ...total, materials: materials.size, top };
}

export function createPerformanceMonitor({ renderer, place = () => '', hitches = () => [], now = () => performance.now() }) {
  // 鏡・水面・影を含めた1フレームの合計を数えるため、描くたびに0へ戻さない
  // renderer.info は Context の復帰で作り直されるため、控えずに毎回読む（autoReset は引き継がれる）
  renderer.info.autoReset = false;
  let places = new Map();
  let plugins = new Map();
  let scopes = new Map();
  let seconds = [];
  let stack = []; // 計測中の処理。中で呼んだ分の時間を引く
  let activePluginTimes = null;
  let activeScopeTimes = null;
  let renderScopes = 0;
  let warmupScopes = 0;
  let frames = 0;
  let last = null;
  let renderMs = 0;
  let warmupMs = 0;
  let second = null;
  const longTasks = [];
  let longTaskObserver = null;
  let longTaskStatus = 'inactive';

  function setDetailedEnabled(enabled) {
    if (!enabled) {
      longTaskObserver?.disconnect();
      longTaskObserver = null;
      longTaskStatus = 'inactive';
      return;
    }
    if (longTaskObserver) return;
    if (typeof PerformanceObserver === 'undefined' || !PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      longTaskStatus = 'unsupported';
      return;
    }
    try {
      longTaskObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          longTasks.push({ at: round(entry.startTime), duration: round(entry.duration) });
          if (longTasks.length > 100) longTasks.shift();
        }
      });
      longTaskObserver.observe({ type: 'longtask', buffered: true });
      longTaskStatus = 'active';
    } catch {
      longTaskObserver?.disconnect();
      longTaskObserver = null;
      longTaskStatus = 'unavailable';
    }
  }

  const push = (list, value) => {
    list.push(value);
    if (list.length > FRAMES) list.shift();
  };
  const here = (name) => {
    if (!places.has(name)) places.set(name, { frames: 0, paced: 0, interval: [], cpu: [], render: [], warmup: [], gpu: [], calls: [], triangles: [], renderScopes: [], warmupScopes: [] });
    return places.get(name);
  };
  const gpu = createGpuTimer(renderer.getContext?.(), (ms, target) => {
    push(target.gpu, ms);
    second?.gpu.push(ms);
  });

  function closeSecond(time, name) {
    if (second && time - second.start < 1000) return;
    if (second?.cpu.length) {
      const span = (time - second.start) / 1000;
      seconds.push({
        at: Math.round(second.start / 1000),
        place: second.name,
        fps: Math.round(second.cpu.length / span),
        paced: second.paced,
        frameMax: round(Math.max(0, ...second.interval)),
        cpu: round(statistics(second.cpu).avg),
        cpuMax: round(Math.max(...second.cpu)),
        render: round(statistics(second.render).avg),
        warmup: round(statistics(second.warmup).avg),
        gpu: round(statistics(second.gpu)?.avg),
        calls: second.calls,
        triangles: second.triangles,
        renderScopes: second.renderScopes,
        warmupScopes: second.warmupScopes,
        programs: renderer.info.programs?.length ?? 0,
        textures: renderer.info.memory.textures,
        geometries: renderer.info.memory.geometries,
        heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
        pixelRatio: round(renderer.getPixelRatio(), 2)
      });
      if (seconds.length > SECONDS) seconds.shift();
    }
    second = { start: time, name, paced: 0, interval: [], cpu: [], render: [], warmup: [], gpu: [], calls: 0, triangles: 0, renderScopes: 0, warmupScopes: 0 };
  }

  const monitor = {
    frame(run, { paced = false } = {}) {
      const start = now();
      const name = place();
      const target = here(name);
      closeSecond(start, name);
      renderer.info.reset();
      renderMs = 0;
      warmupMs = 0;
      renderScopes = 0;
      warmupScopes = 0;
      activePluginTimes = new Map();
      activeScopeTimes = new Map();
      stack = [];
      gpu.begin(target);
      try {
        run();
      } finally {
        gpu.end();
        const cpu = now() - start;
        frames++;
        target.frames++;
        if (paced) {
          target.paced++;
          second.paced++;
        } else if (last !== null) {
          push(target.interval, start - last);
          second.interval.push(start - last);
        }
        last = start;
        push(target.cpu, cpu);
        push(target.render, renderMs);
        push(target.warmup, warmupMs);
        push(target.calls, renderer.info.render.calls);
        push(target.triangles, renderer.info.render.triangles);
        push(target.renderScopes, renderScopes);
        push(target.warmupScopes, warmupScopes);
        for (const [id, entry] of plugins) {
          entry.frames.push(activePluginTimes.get(id) ?? 0);
          if (entry.frames.length > FRAMES) entry.frames.shift();
        }
        for (const [id, entry] of scopes) {
          entry.frames.push(activeScopeTimes.get(id) ?? 0);
          if (entry.frames.length > FRAMES) entry.frames.shift();
        }
        activePluginTimes = null;
        activeScopeTimes = null;
        second.cpu.push(cpu);
        second.render.push(renderMs);
        second.warmup.push(warmupMs);
        second.calls = Math.max(second.calls, renderer.info.render.calls);
        second.triangles = Math.max(second.triangles, renderer.info.render.triangles);
        second.renderScopes += renderScopes;
        second.warmupScopes += warmupScopes;
      }
    },
    skip() {
      last = null;
      second = null;
    },
    render(draw, { background = false } = {}) {
      if (background) warmupScopes++;
      else renderScopes++;
      const start = now();
      try {
        return draw();
      } finally {
        const spent = now() - start;
        if (background) warmupMs += spent;
        else renderMs += spent;
      }
    },
    measure: (id, fn, label = 'callback') =>
      function measured(...args) {
        const item = { child: 0 };
        stack.push(item);
        const start = now();
        try {
          return fn.apply(this, args);
        } finally {
          const spent = now() - start;
          stack.pop();
          const outer = stack.at(-1);
          if (outer) outer.child += spent;
          const own = spent - item.child;
          const entry = plugins.get(id) ?? { total: 0, maxCall: 0, frames: Array(frames).fill(0) };
          entry.total += own;
          entry.maxCall = Math.max(entry.maxCall, own);
          if (activePluginTimes) activePluginTimes.set(id, (activePluginTimes.get(id) ?? 0) + own);
          plugins.set(id, entry);
          const scopeId = `${id}:${label}`;
          const scope = scopes.get(scopeId) ?? { id: scopeId, total: 0, maxCall: 0, frames: Array(frames).fill(0) };
          scope.total += own;
          scope.maxCall = Math.max(scope.maxCall, own);
          if (activeScopeTimes) activeScopeTimes.set(scopeId, (activeScopeTimes.get(scopeId) ?? 0) + own);
          scopes.set(scopeId, scope);
        }
      },
    // Context の復帰後に呼ぶ
    restart: () => gpu.restart(),
    latest: () => seconds.at(-1) ?? null,
    setDetailedEnabled,
    data: () => ({
      gpuTimer: gpu.supported,
      longTasks: { status: longTaskStatus, entries: [...longTasks] },
      places: Object.fromEntries(
        [...places].map(([name, p]) => [
          name || '-',
          {
            frames: p.frames,
            paced: p.paced,
            ...Object.fromEntries(['interval', 'cpu', 'render', 'warmup', 'gpu', 'calls', 'triangles', 'renderScopes', 'warmupScopes'].map((key) => [key, statistics(p[key])]))
          }
        ])
      ),
      scopes: [...scopes.values()]
        .map((entry) => ({
          id: entry.id,
          perFrame: round(entry.total / Math.max(1, frames), 3),
          p95: statistics(entry.frames)?.p95 ?? 0,
          max: statistics(entry.frames)?.max ?? 0,
          maxCall: round(entry.maxCall)
        }))
        .sort((a, b) => b.perFrame - a.perFrame),
      plugins: [...plugins]
        .map(([id, entry]) => ({
          id,
          perFrame: round(entry.total / Math.max(1, frames), 3),
          p95: statistics(entry.frames)?.p95 ?? 0,
          max: statistics(entry.frames)?.max ?? 0,
          maxCall: round(entry.maxCall)
        }))
        .sort((a, b) => b.perFrame - a.perFrame),
      hitches: hitches(),
      seconds: [...seconds]
    }),
    // recent: 1秒ごとの値を、新しい方から何行入れるか
    report({ recent = 20 } = {}) {
      const data = monitor.data();
      const cell = (s) => (s ? `${s.avg}/${s.p95}/${s.max}` : '-');
      const lines = ['[perf] avg/p95/max  ms', 'place | frames(paced) | interval | cpu | render | warmup | gpu | calls | ktris | renderScopes(avg/max) | warmupScopes(avg/max)'];
      for (const [name, p] of Object.entries(data.places)) {
        const tris = p.triangles && `${Math.round(p.triangles.avg / 1000)}/${Math.round(p.triangles.max / 1000)}`;
        lines.push([name, `${p.frames}(${p.paced})`, cell(p.interval), cell(p.cpu), cell(p.render), cell(p.warmup), cell(p.gpu), p.calls ? `${Math.round(p.calls.avg)}/${p.calls.max}` : '-', tris || '-', p.renderScopes ? `${p.renderScopes.avg}/${p.renderScopes.max}` : '-', p.warmupScopes ? `${p.warmupScopes.avg}/${p.warmupScopes.max}` : '-'].join(' | '));
      }
      lines.push(`[longtasks] ${data.longTasks.status} ${data.longTasks.entries.length}`);
      for (const task of data.longTasks.entries.slice(-10)) lines.push(`  ${task.at} ${task.duration}ms`);
      lines.push('[plugins] ms/frame (p95/max; callMax)', data.plugins.slice(0, 15).map((p) => `${p.id} ${p.perFrame} (${p.p95}/${p.max}; ${p.maxCall})`).join(', ') || '-');
      lines.push('[hooks/phases] ms/frame (p95/max; callMax)', data.scopes.slice(0, 30).map((p) => `${p.id} ${p.perFrame} (${p.p95}/${p.max}; ${p.maxCall})`).join(', ') || '-');
      lines.push(`[hitches] ${data.hitches.length}: at gap work +programs +textures +error`);
      for (const h of data.hitches.slice(-20)) lines.push([h.at, h.gap, h.work, h.programs, h.textures, h.error ? `${h.error.name}: ${h.error.message}` : '-'].join(' '));
      if (recent && data.seconds.length) {
        const keys = Object.keys(data.seconds[0]);
        lines.push('[seconds]', keys.join(','), ...data.seconds.slice(-recent).map((row) => keys.map((key) => row[key] ?? '').join(',')));
      }
      return lines.join('\n');
    },
    reset() {
      places = new Map();
      plugins = new Map();
      scopes = new Map();
      seconds = [];
      longTasks.length = 0;
      frames = 0;
      monitor.skip();
    }
  };
  return monitor;
}
