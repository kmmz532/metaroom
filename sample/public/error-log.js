/* Sample diagnostics, deliberately loaded before the application module. */
(() => {
  'use strict';
  const LIMIT = 50, MAX_TEXT = 12000;
  const entries = [];
  let count = 0, dropped = 0, ui = null, workerBuild = 'unknown';
  function requestBuild(){
    const controller=navigator.serviceWorker?.controller;
    workerBuild=controller?'unknown':'not controlled';
    if(!controller||typeof MessageChannel==='undefined')return;
    const channel=new MessageChannel();
    const timer=setTimeout(()=>channel.port1.close(),1500);
    channel.port1.onmessage=event=>{
      clearTimeout(timer);channel.port1.close();
      if(navigator.serviceWorker.controller===controller&&typeof event.data?.build==='string')workerBuild=event.data.build.slice(0,64);
      if(ui&&!ui.panel.hidden)ui.log.value=reportText();
    };
    try{controller.postMessage({type:'get-build'},[channel.port2]);}catch{clearTimeout(timer);channel.port1.close();}
  }
  navigator.serviceWorker?.addEventListener('controllerchange',requestBuild);
  requestBuild();
  const original = console.error;
  function describe(value) {
    try {
      if (value instanceof Error) return value.stack || value.name + ': ' + value.message;
      if (typeof value === 'string') return value;
      if (typeof value !== 'object' || value === null) return String(value);
      const seen = new WeakSet();
      return JSON.stringify(value, (_key, item) => {
        if (typeof item === 'bigint') return String(item) + 'n';
        if (item instanceof Error) return item.stack || item.message;
        if (item && typeof item === 'object') {
          if (seen.has(item)) return '[Circular]';
          seen.add(item);
        }
        return item;
      }, 2) ?? String(value);
    } catch { return '[Unable to format value]'; }
  }
  function report(kind, values) {
    try {
      const message = values.map(describe).join(' ').slice(0, MAX_TEXT);
      const last = entries.at(-1);
      count++;
      if (last?.kind === kind && last.message === message) last.repeat++;
      else {
        entries.push({kind, message, time: new Date().toISOString(), repeat: 1});
        if (entries.length > LIMIT) { dropped += entries.shift().repeat; }
      }
      render();
    } catch { /* Diagnostics must never interrupt the application. */ }
  }
  function reportText() {
    const page = location.origin + location.pathname;
    return [
      'metaroom sample error log',
      'URL: ' + page,
      'Browser: ' + navigator.userAgent,
      'Application: ' + (document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? 'unknown'),
      'PWA build: ' + workerBuild,
      'Errors: ' + count + (dropped ? ' (older entries omitted: ' + dropped + ')' : ''),
      ...entries.map(e => '[' + e.time + '] ' + e.kind + (e.repeat > 1 ? ' (×' + e.repeat + ')' : '') + '\n' + e.message)
    ].join('\n\n');
  }
  function render() {
    if (!ui && document.body) init();
    if (!ui) return;
    ui.root.hidden = !count;
    ui.toggle.textContent = 'Errors (' + count + ')';
    if (!ui.panel.hidden) ui.log.value = reportText();
  }
  function init() {
    const root = document.createElement('aside');
    root.id = 'sample-error-log'; root.hidden = true;
    root.setAttribute('aria-label','Sample diagnostics');
    const shadow = root.attachShadow({mode:'open'});
    shadow.innerHTML = '<style>:host{position:fixed;right:max(10px,env(safe-area-inset-right));top:max(10px,env(safe-area-inset-top));z-index:2147483647;color:#f4e8e6;font:13px system-ui,sans-serif}:host([hidden]),[hidden]{display:none!important}button{font:inherit;color:inherit;background:#382321;border:1px solid #b56b60;padding:7px 10px;cursor:pointer;border-radius:5px}button:focus-visible{outline:2px solid white}section{box-sizing:border-box;margin-top:6px;width:min(620px,calc(100vw - 20px));padding:12px;background:#211b1b;border:1px solid #a95d52;border-radius:6px;box-shadow:0 6px 20px #0008}header{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:8px}strong{margin-right:auto}textarea{box-sizing:border-box;display:block;width:100%;height:min(52vh,420px);resize:vertical;background:#100f0f;color:#eee;border:1px solid #6e5551;padding:8px;font:12px ui-monospace,monospace;white-space:pre;user-select:text;-webkit-user-select:text}p{margin:8px 0 0;font-size:11px;color:#c9b7b3}@media(any-pointer:coarse){textarea{font-size:16px}button{touch-action:manipulation}}</style><button type="button" id="toggle" aria-expanded="false">Errors</button><section hidden><header><strong>Console errors</strong><button type="button" id="copy">Copy / コピー</button><button type="button" id="clear">Clear</button><button type="button" id="recover">PWA復旧 / Reset</button><button type="button" id="close">Close</button></header><textarea readonly aria-label="Error log" spellcheck="false"></textarea><p role="status">共有前にログに個人情報が含まれていないか確認してください。</p></section>';
    const toggle = shadow.querySelector('#toggle'), panel = shadow.querySelector('section'), log = shadow.querySelector('textarea'), status = shadow.querySelector('p');
    const open = value => {
      panel.hidden = !value; toggle.setAttribute('aria-expanded', String(value));
      if (value) { log.value = reportText(); }
    };
    toggle.addEventListener('click', () => open(panel.hidden));
    shadow.querySelector('#close').addEventListener('click', () => open(false));
    shadow.querySelector('#clear').addEventListener('click', () => { entries.length = 0; count = dropped = 0; open(false); render(); });
    shadow.querySelector('#copy').addEventListener('click', async () => {
      log.value = reportText();
      try {
        await navigator.clipboard.writeText(log.value);
        status.textContent = 'Copied / コピーしました';
      } catch {
        log.focus(); log.select();
        let copied = false;
        try { copied = document.execCommand('copy'); } catch {}
        status.textContent = copied ? 'Copied / コピーしました' : '選択したログを手動でコピーしてください。';
      }
    });
    const recover = shadow.querySelector('#recover');
    recover.hidden = !navigator.serviceWorker;
    recover.addEventListener('click', async () => {
      if (!confirm('MetaroomのService Workerとアプリキャッシュを削除して再取得します。オンライン接続が必要です。設定や保存データは残ります。続行しますか？')) return;
      recover.disabled = true;
      status.textContent = '接続を確認中…';
      try {
        const scope = new URL('./', location.href).href;
        const probe = new URL('sw.js', scope);
        probe.searchParams.set('recovery', String(Date.now()));
        const response = await fetch(probe, {cache:'no-store'});
        if (!response.ok || !/javascript|ecmascript/i.test(response.headers.get('content-type') || '')) throw Error('Service Workerを取得できません');
        status.textContent = 'PWAキャッシュを削除中…';
        const registrations = await navigator.serviceWorker.getRegistrations();
        for (const reg of registrations) {
          if (reg.scope === scope) await reg.unregister();
        }
        const prefix = 'metaroom-sample:' + scope + ':';
        for (const key of await caches.keys()) {
          if (key.startsWith(prefix)) await caches.delete(key);
        }
        const next = new URL(location.href);
        next.searchParams.set('pwa-recovery', String(Date.now()));
        location.replace(next.href);
      } catch (error) {
        status.textContent = '復旧に失敗: ' + (error.message || error);
        recover.disabled = false;
      }
    });
    // Prevent gameplay input from consuming selection/copy gestures.
    for (const name of ['pointerdown','pointerup','click','keydown','keyup','contextmenu','wheel']) root.addEventListener(name, e => e.stopPropagation());
    document.body.append(root); ui = {root,toggle,panel,log};
  }
  console.error = function (...values) {
    try { original.apply(console, values); } finally { report('console.error', values); }
  };
  window.addEventListener('error', event => {
    if (event.error || event.message) {
      report('window.error', [event.error || event.message, event.filename ? event.filename + ':' + event.lineno + ':' + event.colno : '']);
    } else {
      const target = event.target;
      const url = target?.currentSrc || target?.src || target?.href;
      if (url) report('resource error', [target.tagName || 'resource', url]);
    }
  }, true);
  window.addEventListener('unhandledrejection', event => report('unhandledrejection', [event.reason]));
  if (document.body) render();
  else document.addEventListener('DOMContentLoaded', render, {once:true});
})();
