// デバッグ用のパネル（URL に ?debug=1 または #debug を付けると有効）。重さの数値と記録を表示し、コピー・保存する。
//
// options
//   log: 記録先（debug.js の createDebugLog。省略すると作る）
// 登録先
//   debug-bar: パネルに加える行。値は bar(log)（要素の配列を返す）
//   debug-pick: Alt を押しながらクリックしたとき、描かれている材質を調べる物。値は root()（three.js のオブジェクト）
//   placement: 配置と操作の診断の指定（placement-view.js）
// パネルは最初のフレームで作る（ほかの機能が登録し終えてから）
// API: { log, enabled, report(), placement }。コンソールからは metaroomDebug で使う
import { createDebugLog, createDebugPanel, DEBUG_ENABLED, debugButton, pickObject } from '../../debug.js';
import { savePref } from '../../prefs.js';
import { sceneStatistics } from '../../performance-monitor.js';
import { measurePortalRoomCandidates } from '../../world/area-visibility-diagnostics.js';
import { createPlacementView } from './placement-view.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

export const lang = { ja_jp, en_us };

const REFRESH_SECONDS = 1;

function gpuName(renderer) {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
}

function download(name, text) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default function debug({ log: sharedLog = null, placement: placementOptions = {} } = {}) {
  return {
    id: 'debug',
    lang,
    setup(context) {
      context.defineRegistry('debug-bar');
      context.defineRegistry('debug-pick');
      const { t, render: { renderer, scene, performance: monitor, rendering }, ui: { showToast } } = context;
      const log = sharedLog ?? createDebugLog({ renderer });
      const placement = createPlacementView(context, placementOptions);
      let enabled = DEBUG_ENABLED && Boolean(monitor);
      let panelPreference = enabled;
      let panel = null;
      const setEnabled = value => { panelPreference = enabled = Boolean(value); savePref('debug-panel', enabled); log.enabled = enabled; context.debug.setActive(enabled); if (panel) panel.style.display = enabled ? '' : 'none'; };
      context.settings.addSection({ id: 'debug', order: 999, label: t('metaroom.debug.settings'), items: () => [
        { type: 'toggle', label: t('metaroom.debug.panel'), value: () => panelPreference, set: setEnabled },
        { type: 'toggle', label: t('metaroom.debug.placement'), value: () => placement.shown, set: placement.setShown },
        { type: 'button', label: t('metaroom.debug.clearCache'), button: t('metaroom.debug.clearCache'),
          run: async () => {
            try {
              const registrations = await navigator.serviceWorker?.getRegistrations() ?? [];
              await Promise.all(registrations.map((registration) => registration.unregister()));
              const keys = await caches.keys();
              await Promise.all(keys.map((key) => caches.delete(key)));
            } finally { location.reload(); }
          } },
        ...context.hooks.applyFilters('settings:debug', [])
      ] });
      if (!monitor) return { log, enabled, placement, report: () => '' };

      const sceneLines = () => {
        const { top, ...total } = sceneStatistics(scene);
        return [
          '[scene] ' + Object.entries(total).map(([key, value]) => `${key} ${value}`).join(', '),
          ...top.map((entry) => `${entry.name}: ${entry.meshes} meshes, ${entry.triangles} tris`)
        ].join('\n');
      };
      const portalRoomVisibility = () => {
        const portal = context.plugin('portal', { optional: true });
        const rooms = context.registry('room');
        if (!portal || rooms.entries().length === 0) return null;
        const currentId = portal.room();
        return measurePortalRoomCandidates({
          rooms: rooms.entries(),
          portals: portal.list(),
          currentId,
          nextId: portal.current()?.to ?? currentId
        });
      };
      const portalRoomLine = () => {
        const result = portalRoomVisibility();
        if (!result) return '[portal-room-candidates] unavailable';
        return [
          `[portal-room-candidates] ${result.candidateCount} candidates / ${result.visibleCount} visible`,
          `depth ${result.maxDepth}, ${result.searchMs.toFixed(3)} ms`,
          `candidate-not-visible ${result.candidateNotVisibleCount}`,
          `visible-outside-candidates ${result.visibleOutsideCandidatesCount}`,
          result.truncated ? 'truncated' : null
        ].filter(Boolean).join(' / ');
      };
      const gpu = `gpu: ${gpuName(renderer)}`;
      const positionLine = () => {
        const pos = context.player?.position;
        const room = context.plugin('portal', { optional: true })?.room?.() ?? '-';
        return pos ? `pos: x ${pos.x.toFixed(2)} y ${pos.y.toFixed(2)} z ${pos.z.toFixed(2)} / room ${room}` : 'pos: -';
      };
      const renderLine = () => {
        const leases = rendering?.activeReasons?.join(', ') || 'none';
        const hooks = rendering?.activeHookDetails?.map(({ owner, name, legacy, error }) =>
          `${owner}:${name}${legacy ? '(legacy)' : ''}${error ? '(predicate-error)' : ''}`
        ).join(', ') || 'none';
        return `[render] ${rendering?.running ? 'running' : 'stopped'} / requested ${rendering?.requested ? 'yes' : 'no'} / leases ${leases} / hooks ${hooks}`;
      };
      const report = () => [positionLine(), gpu, renderLine(), monitor.report({ recent: 120 }), portalRoomLine(), sceneLines()].join('\n');
      // 表示中の文は毎秒作り直す。Portal候補の探索は計測のみで、group.visible は変更しない。
      log.sections.push(({ live }) => (live
        ? [positionLine(), gpu, renderLine(), monitor.report(), portalRoomLine(), sceneLines()].join('\n')
        : report()));
      log.details.push(() => ({
        gpu,
        rendering: {
          running: rendering?.running ?? false,
          requested: rendering?.requested ?? false,
          activeReasons: rendering?.activeReasons ?? [],
          scheduledReasons: rendering?.scheduledReasons ?? [],
          activeHooks: rendering?.activeHooks ?? [],
          activeHookDetails: rendering?.activeHookDetails ?? []
        },
        performance: monitor.data(),
        scene: sceneStatistics(scene, 50),
        portalRoomVisibility: portalRoomVisibility()
      }));
      const api = { log, placement, get enabled() { return enabled; }, report, data: () => log.data(), reset: monitor.reset };
      globalThis.metaroomDebug = api;

      context.hooks.filter('input:alt-click', (done, event) => {
        if (done || !enabled) return done;
        for (const [, root] of context.registry('debug-pick').entries()) {
          const object = root();
          if (object) pickObject({ root: object, camera: context.render.camera, event, log, showToast, t });
        }
        return true;
      });

      const live = document.createElement('span');
      live.className = 'debug-live';
      const perfBar = [
        live,
        debugButton(t('metaroom.debug.reset'), () => {
          monitor.reset();
          log.refresh();
        }),
        debugButton(t('metaroom.debug.save'), () =>
          download(`metaroom-debug-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, JSON.stringify(log.data(), null, 2))
        )
      ];
      let clock = 0;
      // The panel is DOM UI. Refresh it on the simulation clock without
      // forcing the WebGL Animation Loop to stay alive.
      context.hooks.on('simulation:tick', (dt) => {
        if (!enabled) return;
        if (!panel) {
          const bars = context
            .registry('debug-bar')
            .entries()
            .map(([, bar]) => bar(log));
          panel = createDebugPanel({ log, t, bars: [perfBar, ...bars] });
          context.onDispose(() => panel?.remove());
        }
        clock += dt;
        if (clock < REFRESH_SECONDS) return;
        clock = 0;
        const s = monitor.latest();
        if (!s) return;
        const leaseReasons = rendering?.activeReasons?.join(', ') || 'none';
        const hookReasons = rendering?.activeHookDetails?.map(({ owner, name, legacy, error }) =>
          `${owner}:${name}${legacy ? '(legacy)' : ''}${error ? '(error)' : ''}`
        ).join(', ') || 'none';
        live.textContent = `${s.fps} fps${s.paced ? ' (idle)' : ''} / loop ${rendering?.running ? 'running' : 'stopped'} / leases ${leaseReasons} / hooks ${hookReasons} / max ${s.frameMax} ms / cpu ${s.cpu} ms / render ${s.render} ms / gpu ${s.gpu ?? '-'} ms / ${s.calls} calls / ${Math.round(s.triangles / 1000)}k tris / ${s.heapMB ?? '-'} MB`;
        log.refresh();
      }, { active: () => enabled });
      return api;
    }
  };
}
