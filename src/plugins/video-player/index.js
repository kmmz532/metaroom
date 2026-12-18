// 動画プレーヤー。screen プラグインの画面に、YouTube の動画か、HTTPS の動画ファイル（MP4 など）を映す。
// 画面が表示されなくなった（エリアを離れた）ときは、再生を止めて画面を戻す。
//
// 戻り値の API
//   open(screenId, { title? }): URL を入力するダイアログを開く
//   play(screenId, url): 再生する。URL が使えなければ false を返す
//   stop(screenId): 止めて画面を戻す
import { mediaSource } from './media-source.js';
import { isShown } from '../../util.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };
export { mediaSource };

export default function videoPlayer() {
  return {
    id: 'video-player',
    requires: ['screen'],
    lang,
    setup(context) {
      const { t, dialog, showToast } = context;
      const screens = context.plugin('screen');
      const videos = new Map();
      const playing = new Set();
      const sources = new Map();
      const sessions = new Map();

      function stop(id) {
        sessions.delete(id);
        const video = videos.get(id);
        if (video) {
          video.pause();
          video.removeAttribute('src');
          video.load();
        }
        if (playing.delete(id)) screens.clear(id);
      }

      function play(id, text) {
        const source = mediaSource(text);
        if (!source || !screens.get(id)) return false;
        stop(id);
        playing.add(id);
        const session = Symbol(id);
        sessions.set(id, session);
        sources.set(id, text.trim());
        if (source.kind !== 'video') {
          const frame = document.createElement('iframe');
          frame.src = source.url;
          frame.title = source.kind === 'youtube' ? 'YouTube' : 'Niconico';
          frame.setAttribute('allowfullscreen', '');
          frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
          frame.referrerPolicy = 'strict-origin-when-cross-origin';
          Object.assign(frame.style, { display: 'block', width: '100%', height: '100%', border: '0', background: '#000' });
          if (!screens.showElement(id, frame, { interactive: true })) { stop(id); return false; }
          return true;
        }
        let video = videos.get(id);
        if (!video) {
          video = document.createElement('video');
          video.playsInline = true;
          video.crossOrigin = 'anonymous';
          videos.set(id, video);
        }
        video.src = source.url;
        screens.showVideo(id, video);
        video.play().catch(() => {
          if (sessions.get(id) !== session) return;
          stop(id);
          showToast?.(t('video-player.failed'));
        });
        return true;
      }

      // Keep the iframe in its original DOM position: moving it reloads playback.
      // Fullscreen promotes the existing wrapper to the browser top layer.
      async function operate(id) {
        const screen = screens.get(id);
        const wrapper = screen?.element?.wrapper;
        if (wrapper) {
          wrapper.classList.add('video-operating');
          try { await wrapper.requestFullscreen(); }
          catch { wrapper.classList.remove('video-operating'); showToast?.(t('video-player.failed')); }
          return;
        }
        const video = videos.get(id);
        if (video && playing.has(id)) {
          video.controls = true;
          try {
            // A detached video cannot enter fullscreen; keep the texture source intact.
            const panel = document.createElement('div');
            panel.className = 'video-native-controls';
            panel.append(video);
            if (dialog.openDialog(`video-controls:${id}`, t('video-player.title'), panel)) {
              dialog.onDialogClose(() => { video.controls = false; video.remove(); });
            } else { video.controls = false; video.remove(); }
          } catch { video.controls = false; }
        }
      }
      function fullscreenChanged() {
        for (const id of playing) {
          const wrapper = screens.get(id)?.element?.wrapper;
          if (wrapper && document.fullscreenElement !== wrapper && !wrapper.contains(document.fullscreenElement)) wrapper.classList.remove('video-operating');
        }
      }
      document.addEventListener('fullscreenchange', fullscreenChanged);

      function browse(id, initialUrl) {
        if (!screens.get(id)) return false;
        function normalize(value) {
          try {
            const url = new URL(value.includes('://') ? value : 'https://' + value);
            return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
          } catch { return null; }
        }
        const initial = normalize(initialUrl.trim());
        if (!initial) return false;
        stop(id);
        const root = document.createElement('div');
        root.className = 'screen-browser';
        const tabs = document.createElement('div');
        tabs.className = 'screen-browser-tabs';
        const form = document.createElement('form');
        const address = document.createElement('input');
        address.type = 'text';
        address.addEventListener('keydown', event => { if (event.key !== 'Escape') event.stopPropagation(); });
        address.addEventListener('keyup', event => event.stopPropagation());
        address.setAttribute('aria-label', t('video-player.url'));
        const views = document.createElement('div');
        views.className = 'screen-browser-views';
        const entries = [];
        let active;
        function button(label, run) {
          const b = document.createElement('button');
          b.type = 'button'; b.textContent = label; b.onclick = run;
          return b;
        }
        function activate(entry) {
          active = entry;
          for (const item of entries) {
            item.frame.hidden = item !== entry;
            item.tab.setAttribute('aria-pressed', String(item === entry));
          }
          address.value = entry.url;
          refreshBrowser();
        }
        function navigate(entry, value, record = true) {
          const url = normalize(value.trim());
          if (!url) return;
          if (record && entry.history[entry.index] !== url) {
            entry.history.splice(entry.index + 1);
            entry.history.push(url);
            entry.index = entry.history.length - 1;
          }
          entry.url = url;
          const media = mediaSource(url);
          const destination = media && media.kind !== 'video' ? media.url : url;
          // Same-origin pages could remove their own sandbox. External pages
          // retain the normal origin privileges needed for storage and login.
          const sameOrigin = new URL(destination).origin === location.origin;
          entry.frame.setAttribute('sandbox', sameOrigin
            ? 'allow-scripts allow-forms allow-popups'
            : 'allow-scripts allow-same-origin allow-forms allow-popups allow-pointer-lock allow-downloads allow-modals allow-presentation allow-popups-to-escape-sandbox');
          entry.frame.src = destination;
          entry.tab.textContent = new URL(url).hostname;
          address.value = url;
          refreshBrowser();
        }
        function add(url) {
          const frame = document.createElement('iframe');
          frame.title = t('video-player.browser');
          // Match Clubroom for external sites, but never combine scripts and
          // same-origin privileges for pages served by the host application.
          frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-pointer-lock allow-downloads allow-modals allow-presentation allow-popups-to-escape-sandbox');
          frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture; clipboard-read; clipboard-write';
          frame.allowFullscreen = true;
          frame.referrerPolicy = 'strict-origin-when-cross-origin';
          const entry = { frame, url, history: [], index: -1, zoom: 100, tab: button('', () => activate(entry)) };
          entries.push(entry);
          tabs.insertBefore(entry.tab, plus);
          views.append(frame);
          navigate(entry, url);
          activate(entry);
        }
        const plus = button('+', () => { if (entries.length < 8) add('https://example.com'); });
        tabs.append(plus);
        const close = button('×', () => {
          if (entries.length <= 1) return;
          const index = entries.indexOf(active);
          active.frame.remove(); active.tab.remove(); entries.splice(index, 1);
          activate(entries[Math.max(0, index - 1)]);
        });
        const reload = button('↻', () => { active.frame.src = active.frame.src; });
        const external = button('↗', () => window.open(active.url, '_blank', 'noopener,noreferrer'));
        external.title = t('video-player.external');
        reload.title = t('video-player.reload');
        const back = button('←', () => { if (active.index > 0) navigate(active, active.history[--active.index], false); });
        const forward = button('→', () => { if (active.index + 1 < active.history.length) navigate(active, active.history[++active.index], false); });
        const zoomLabel = document.createElement('output');
        function zoom(delta) {
          active.zoom = Math.max(50, Math.min(200, active.zoom + delta));
          refreshBrowser();
        }
        const minus = button('−', () => zoom(-10));
        const larger = button('+', () => zoom(10));
        function refreshBrowser() {
          if (!active) return;
          back.disabled = active.index <= 0;
          forward.disabled = active.index >= active.history.length - 1;
          zoomLabel.value = active.zoom + '%';
          active.frame.style.width = 10000 / active.zoom + '%';
          active.frame.style.height = 10000 / active.zoom + '%';
          active.frame.style.transform = 'scale(' + active.zoom / 100 + ')';
          active.frame.style.transformOrigin = 'top left';
          close.disabled = entries.length <= 1;
          plus.disabled = entries.length >= 8;
        }
        form.append(back, forward, reload, address, minus, zoomLabel, larger, external, close);
        form.onsubmit = event => { event.preventDefault(); navigate(active, address.value); };
        root.append(tabs, form, views);
        add(initial);
        if (!screens.showElement(id, root, { interactive: true })) return false;
        playing.add(id);
        sources.set(id, initial);
        return true;
      }

      function open(id, { title } = {}) {
        const panel = document.createElement('form');
        panel.className = 'video-player-form';
        const preview = document.createElement('p');
        preview.setAttribute('aria-live', 'polite');
        const label = document.createElement('label');
        label.textContent = t('video-player.url');
        const url = document.createElement('input');
        url.type = 'url';
        url.required = true;
        url.placeholder = t('video-player.placeholder');
        url.value = sources.get(id) ?? '';
        url.autocomplete = 'off';
        label.append(url);
        function updateSource() {
          const source = mediaSource(url.value);
          preview.textContent = source ? (source.kind === 'youtube' ? 'YouTube' : source.kind === 'niconico' ? 'Niconico' : 'HTTPS Video') : '';
        }
        url.addEventListener('input', updateSource);
        updateSource();
        const status = document.createElement('p');
        status.setAttribute('role', 'status');
        const buttons = document.createElement('div');
        buttons.className = 'video-player-buttons';
        const start = document.createElement('button');
        start.type = 'submit';
        start.className = 'btn';
        start.textContent = t('video-player.play');
        const end = document.createElement('button');
        end.type = 'button';
        end.className = 'btn';
        end.textContent = t('video-player.stop');
        function refresh() {
          end.disabled = !playing.has(id);
          reload.disabled = !playing.has(id);
          controls.disabled = !playing.has(id);
          status.textContent = t(playing.has(id) ? 'video-player.active' : 'video-player.idle');
        }
        panel.onsubmit = event => {
          event.preventDefault();
          if (!play(id, url.value)) { status.textContent = t('video-player.failed'); return; }
          refresh();
          dialog.closeDialog();
        };
        end.onclick = () => { stop(id); refresh(); };
        const reload = document.createElement('button');
        reload.type = 'button';
        reload.className = 'btn';
        reload.textContent = t('video-player.reload');
        reload.onclick = () => { if (sources.has(id)) { play(id, sources.get(id)); refresh(); } };
        const controls = document.createElement('button');
        controls.type = 'button';
        controls.className = 'btn';
        controls.textContent = t('video-player.controls');
        controls.onclick = () => { dialog.closeDialog(); void operate(id); };
        const browser = document.createElement('button');
        browser.type = 'button';
        browser.className = 'btn';
        browser.textContent = t('video-player.browser');
        browser.onclick = () => { if (browse(id, url.value || 'https://example.com')) dialog.closeDialog(); };
        buttons.append(browser, controls, reload, end, start);
        panel.append(label, preview, status, buttons);
        refresh();
        dialog.openDialog(`video-player:${id}`, title ?? t('video-player.title'), panel);
      }

      context.on('frame', () => {
        for (const id of playing) if (!isShown(screens.get(id)?.mesh)) stop(id);
      });
      context.onDispose(() => { document.removeEventListener('fullscreenchange', fullscreenChanged); for (const id of [...playing]) stop(id); videos.clear(); sources.clear(); });
      return { open, play, stop, browse };
    }
  };
}
