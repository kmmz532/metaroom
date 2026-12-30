// デバッグ表示。URL に ?debug または #debug を付けたときに使用する。
//
//   const log = createDebugLog({ enabled, renderer, formats })（renderer は、あとで決まる場合は関数で渡せる）
//     log(kind, data): 記録する（無効のときは何もしない）
//     log.summary(): 貼り付けやすい要約 / log.full(): 環境と記録の JSON / log.data(): その元の値
//     log.sections: 要約に加える文を返す関数（({ live }) => 文。live は画面に出し続ける文か）/ log.details: JSON に加える値を返す関数
//   createDebugPanel({ log, t, bars }): 画面右下のパネル。bars は追加する行（要素の配列）
//   pickObject({ root, camera, event, log, showToast, t }): クリックした位置に描かれている材質を記録する
import * as THREE from 'three';
import { createMeshRay } from './mesh-ray.js';
import { loadPref } from './prefs.js';

export const DEBUG_ENABLED =
  loadPref('debug-panel', false) || (typeof location !== 'undefined' && (!['0', null].includes(new URLSearchParams(location.search).get('debug')) || location.hash === '#debug'));

const NL = '\n';
const formatError = (e) => [`ERROR ${e.message || ''} ${e.at || e.url || ''}`];
const formatJson = (e) => [
  `${e.kind}: ${JSON.stringify(Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'kind')))}`
];
// アバターの読み込み（metaroom/avatar/avatar-loader.js）が記録する種類の書式
export const AVATAR_DEBUG_FORMATS = {
  files: (e) => [`files: ${e.files.length} / images: ${[...new Set(e.images)].join(', ')}`],
  material: (e) => [
    `M ${e.mesh} / ${e.material} -> ${e.texture || '-'} [${e.textureSource}] ${e.renderMode}${e.originalTransparent ? ' transparent' : ''}${e.originalMaps.length ? ' maps:' + e.originalMaps.map((m) => m.split('=')[0]).join('+') : ''}`
  ],
  meshes: (e) => ['meshes: ' + e.list.join(', ')],
  loaded: (e) => [`loaded: ${e.file} / pool: ${e.texturePool.join(', ')}`],
  error: formatError,
  textureError: formatError,
  console: (e) => [`${e.level.toUpperCase()} ${e.message}`]
};

export function createDebugLog({ enabled = DEBUG_ENABLED, renderer = null, formats = AVATAR_DEBUG_FORMATS } = {}) {
  const entries = [];
  let area = null;
  let queued = false;
  const environment = () => `three r${THREE.REVISION} / ${innerWidth}x${innerHeight}@${devicePixelRatio}`;
  function log(kind, data) {
    if (!log.enabled) return;
    entries.push({ kind, ...data });
    console.log('[debug]', kind, data);
    // 大量に記録しても、まとめて1回だけ書き換える
    if (area && !queued) {
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        log.refresh();
      });
    }
  }
  log.enabled = enabled;
  // コンソールの警告・エラーと未処理の例外もパネルに出す（実機でコンソールを開けないときのため）
  if (enabled && typeof addEventListener === 'function') {
    const show = (value) => value instanceof Error ? `${value.message}\n${value.stack ?? ''}`
      : typeof value === 'string' ? value : (() => { try { return JSON.stringify(value); } catch { return String(value); } })();
    for (const level of ['warn', 'error']) {
      const original = console[level].bind(console);
      console[level] = (...args) => {
        original(...args);
        log('console', { level, message: args.map(show).join(' ') });
      };
    }
    addEventListener('error', (e) => log('error', { message: e.message, at: `${e.filename}:${e.lineno}:${e.colno}` }));
    addEventListener('unhandledrejection', (e) => log('console', { level: 'error', message: show(e.reason) }));
  }
  log.entries = entries;
  log.sections = [];
  log.details = [];
  // 表示を新しくする。隠れている間と、文を選んでいる間は書き換えない
  log.view = 'all'; // all / errors / diag / perf
  log.refresh = () => {
    if (!area || area.style.display === 'none' || document.activeElement === area) return;
    const { scrollTop } = area;
    area.value = log.summary({ live: true, view: log.view });
    area.scrollTop = scrollTop;
  };
  log.attach = (textarea) => {
    area = textarea;
    log.refresh();
  };
  log.summary = ({ live = false, view = 'all' } = {}) => {
    const lines = [`env: ${environment()}`];
    if (view === 'all' || view === 'perf') for (const section of log.sections) lines.push(section({ live }));
    const shown = view === 'errors'
      ? entries.filter((e) => ['console', 'error', 'textureError'].includes(e.kind))
      : view === 'diag'
        ? entries.filter((e) => e.kind === 'console' && /^\[(bangs|paint)\]/.test(e.message))
        : view === 'perf' ? [] : entries;
    for (const e of shown) lines.push(...(formats[e.kind] || formatJson)(e));
    return ['```', ...lines, '```'].join(NL);
  };
  log.data = () => {
    const env = {
      userAgent: navigator.userAgent,
      viewport: `${innerWidth}x${innerHeight} @${devicePixelRatio}`,
      three: THREE.REVISION,
      maxAnisotropy: (typeof renderer === 'function' ? renderer() : renderer)?.capabilities.getMaxAnisotropy()
    };
    return { env, ...Object.assign({}, ...log.details.map((detail) => detail())), entries };
  };
  log.full = () => ['```json', JSON.stringify(log.data(), null, 2), '```'].join(NL);
  return log;
}

function button(label, run) {
  const b = document.createElement('button');
  b.textContent = label;
  b.addEventListener('click', run);
  return b;
}
async function copy(text, area) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    area.select();
    document.execCommand('copy');
  }
}
export { button as debugButton };

export function createDebugPanel({ log, t, bars = [] }) {
  if (!log.enabled) return null;
  const panel = document.createElement('div');
  panel.className = 'debug-panel';
  const bar = document.createElement('div');
  bar.className = 'debug-panel-bar';
  const title = document.createElement('span');
  title.textContent = t('metaroom.debug.title');
  const area = document.createElement('textarea');
  area.readOnly = true;
  const flash = (b, done, label) => {
    b.textContent = done;
    setTimeout(() => (b.textContent = label), 1500);
  };
  const perfButton = button(t('metaroom.debug.performance'), () => {
    log.view = log.view === 'perf' ? 'all' : 'perf';
    perfButton.textContent = t(log.view === 'perf' ? 'metaroom.debug.all' : 'metaroom.debug.performance');
    log.refresh();
  });
  const errorsButton = button(t('metaroom.debug.errors'), () => {
    log.view = log.view === 'all' ? 'errors' : log.view === 'errors' ? 'diag' : 'all';
    errorsButton.textContent = t(`metaroom.debug.${log.view === 'all' ? 'errors' : log.view === 'errors' ? 'diag' : 'all'}`);
    log.refresh();
  });
  const copyButton = button(t('metaroom.debug.copy'), async () => {
    area.value = log.summary({ view: log.view });
    await copy(area.value, area);
    flash(copyButton, t('metaroom.debug.copied'), t('metaroom.debug.copy'));
  });
  // 詳細（JSON 全体）はコンソールとこのボタンから取得する
  const fullButton = button(t('metaroom.debug.full'), async () => {
    area.value = log.full();
    await copy(area.value, area);
    flash(fullButton, t('metaroom.debug.fullCopied'), t('metaroom.debug.full'));
  });
  const cacheButton = button(t('metaroom.debug.clearCache'), async () => {
    // Service Worker とキャッシュだけ消して開き直す（保存データは残す）
    try {
      const registrations = await navigator.serviceWorker?.getRegistrations() ?? [];
      await Promise.all(registrations.map((registration) => registration.unregister()));
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    } finally {
      location.reload();
    }
  });
  const hideButton = button(t('metaroom.debug.close'), () => {
    const hidden = area.style.display !== 'none';
    area.style.display = hidden ? 'none' : '';
    hideButton.textContent = t(hidden ? 'metaroom.debug.open' : 'metaroom.debug.close');
    if (!hidden) log.refresh();
  });
  bar.append(title, perfButton, errorsButton, copyButton, fullButton, cacheButton, hideButton);
  const rows = bars.map((items) => {
    const row = document.createElement('div');
    row.className = 'debug-panel-bar';
    row.append(...items);
    return row;
  });
  // パネル上の操作で、視点やキー操作が反応しないようにする
  for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown'])
    panel.addEventListener(type, (e) => e.stopPropagation());
  panel.append(bar, ...rows, area);
  document.body.append(panel);
  log.attach(area);
  return panel;
}

const raycaster = createMeshRay();
export function pickObject({ root, camera, event, log, showToast, t }) {
  if (!root) return;
  const ndc = new THREE.Vector2((event.clientX / innerWidth) * 2 - 1, -(event.clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObject(root, true).filter((h) => h.object.visible);
  const list = hits.slice(0, 4).map((h) => {
    const object = h.object;
    const m = Array.isArray(object.material) ? object.material[h.face ? h.face.materialIndex : 0] : object.material;
    const mode = m?.transparent ? 'blend' : m?.alphaTest ? 'cutout' : 'opaque';
    const uv = h.uv ? `${h.uv.x.toFixed(3)},${h.uv.y.toFixed(3)}` : '-';
    return `${object.userData.isBrowOverlay ? '[brow] ' : ''}${object.name} / ${m ? m.name : '?'} (${mode}${m?.map ? '' : ', no map'}) uv=${uv}`;
  });
  log('pick', { hits: list.length ? list : ['-'] });
  showToast?.(list[0] || t('metaroom.debug.noHit'));
}
