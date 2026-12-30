// 動画プレーヤー。screen プラグインの画面に、YouTube の動画か、HTTPS の動画ファイル（MP4 など）を映す。
// 画面が表示されなくなった（部屋を離れた）ときは、再生を止めて画面を戻す。
//
// 戻り値の API
//   open(screenId, { title? }): URL を入力するダイアログを開く
//   play(screenId, url): 再生する。URL が使えなければ false を返す
//   stop(screenId): 止めて画面を戻す
import * as THREE from 'three';
import { BATCHED_LAYER, createMeshRay } from '../../mesh-ray.js';
import { createScreenBrowser } from './browser.js';
import { mediaSource } from './media-source.js';
import { playbackState, positionAt, sharedSource, SharedVideo } from './shared-video.js';
import { createFollower, nativeControls, niconicoControls, youtubeControls } from './media-controls.js';
import { isShown } from '../../util.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

export const lang = { ja_jp, en_us };
export { mediaSource };

export default function videoPlayer() {
  return {
    id: 'video-player',
    requires: ['screen'],
    lang,
    setup(context) {
      const { t, ui: { dialog, showToast } } = context;
      const screens = context.plugin('screen');
      const videos = new Map();
      const playing = new Set();
      const sources = new Map();
      const sharedVideos = new Map();
      const followers = new Map();
      const monitor = () => context.plugin('monitor', { optional: true });
      const sharedState = id => sharedVideos.get(id)?.state.playback ?? null;
      function enableSharedVideo(id) {
        if (sharedVideos.has(id)) return;
        const video = new SharedVideo();
        sharedVideos.set(id, video);
        context.entities.place('video-player.' + id, video, {
          onChange: () => {
            const value = video.state.playback;
            if (!value) {
              stopLocal(id);
              sources.delete(id);
            } else if (isShown(screens.get(id)?.mesh)) {
              if (!playing.has(id) || sources.get(id) !== value.url || !followers.has(id)) mount(id, value.url, true);
              else followers.get(id)?.sync();
            }
          }
        });
      }
      const change = async (id, name, value) => (await context.entities.perform(sharedVideos.get(id), name, value)).ok;
      let operating = null;
      function exitOperation() {
        if (!operating) return;
        operating.wrapper.classList.remove('display-operating');
        screens.setOperationClip(operating.id, null);
        operating.exit.remove();
        if (operating.position) {
          context.render.camera.position.copy(operating.position);
          context.render.camera.quaternion.copy(operating.rotation);
        }
        const id = operating.id;
        operating = null;
        followers.get(id)?.sync(true);
        window.focus();
      }

      function stopLocal(id) {
        followers.get(id)?.dispose();
        followers.delete(id);
        if (operating?.id === id) exitOperation();
        const video = videos.get(id);
        if (video) {
          videos.delete(id);
          video.pause();
          video.removeAttribute('src');
          video.load();
          video.remove();
        }
        if (playing.delete(id)) screens.clear(id);
        context.invalidate?.();
      }

      async function requestStop(id) {
        if (sharedVideos.has(id)) {
          if (!(await change(id, 'stop'))) return false;
        }
        stopLocal(id);
        sources.delete(id);
        return true;
      }

      function stop(id) { void requestStop(id); }

      async function requestPlay(id, text) {
        const source = mediaSource(text);
        if (!source || !screens.get(id)) return false;
        if (!sharedVideos.has(id)) return mount(id, text, false);
        const url = sharedSource(text);
        if (!url) return false;
        const ok = await change(id, 'play', playbackState(url));
        if (ok) monitor()?.unshareUrl?.(id);
        return ok;
      }

      // Keep the synchronous compatibility entry point; UI code awaits requestPlay.
      function play(id, text) {
        if (!mediaSource(text) || !screens.get(id)) return false;
        if (!sharedVideos.has(id)) return mount(id, text, false);
        if (!sharedSource(text)) return false;
        void requestPlay(id, text);
        return true;
      }

      let playerSerial = 0;
      function mount(id, text, shared) {
        const source = mediaSource(text);
        if (!source || !screens.get(id)) return false;
        stopLocal(id);
        monitor()?.close(id);
        playing.add(id);
        sources.set(id, text.trim());
        let follower;
        const ready = () => follower?.sync(true);
        const failed = () => showToast?.(t('video-player.failed'));
        const blocked = () => showToast?.(t('video-player.autoplayBlocked'));
        if (source.kind !== 'video') {
          const frame = document.createElement('iframe');
          const url = new URL(source.url);
          const playerId = 'metaroom-' + (++playerSerial);
          if (shared) {
            url.searchParams.delete('autoplay');
            if (source.kind === 'youtube') {
              url.searchParams.set('enablejsapi', '1');
              url.searchParams.set('origin', location.origin);
              url.searchParams.set('autoplay', '0');
            } else {
              url.searchParams.set('jsapi', '1');
              url.searchParams.set('playerId', playerId);
            }
          }
          frame.title = source.kind === 'youtube' ? 'YouTube' : 'Niconico';
          frame.setAttribute('allowfullscreen', '');
          frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
          frame.referrerPolicy = 'strict-origin-when-cross-origin';
          Object.assign(frame.style, { display: 'block', width: '100%', height: '100%', border: '0', background: '#000' });
          if (shared && source.kind === 'niconico') {
            follower = createFollower(niconicoControls(frame, playerId, ready, failed), () => sharedState(id));
          }
          frame.src = url.href;
          if (!screens.showElement(id, frame, { interactive: true })) { follower?.dispose(); stopLocal(id); return false; }
          if (shared && source.kind === 'youtube') {
            follower = createFollower(youtubeControls(frame, ready, failed, window, document, blocked), () => sharedState(id));
          }
        } else {
          const video = document.createElement('video');
          video.playsInline = true;
          video.crossOrigin = 'anonymous';
          videos.set(id, video);
          if (shared) follower = createFollower(nativeControls(video, ready, blocked), () => sharedState(id));
          // 共有中の再生は follower が始めるため、取得の失敗は要素から受け取る
          if (shared) video.addEventListener('error', () => { if (videos.get(id) === video) failed(); });
          video.src = source.url;
          screens.showVideo(id, video);
          if (!shared) video.play().catch(failed);
        }
        if (follower) followers.set(id, follower);
        context.invalidate?.();
        return true;
      }

      function sharedControls(id) {
        const initial = sharedState(id);
        if (!initial) return;
        const panel = document.createElement('div');
        panel.className = 'video-player-form display-panel';
        const status = document.createElement('p');
        status.setAttribute('role', 'status');
        const position = document.createElement('input');
        position.type = 'number';
        position.min = '0';
        position.step = '0.1';
        position.setAttribute('aria-label', t('video-player.position'));
        const buttons = document.createElement('div');
        buttons.className = 'video-player-buttons display-current-actions';
        function button(key, run) {
          const el = document.createElement('button');
          el.type = 'button';
          el.className = 'btn';
          el.textContent = t(key);
          el.onclick = run;
          buttons.append(el);
          return el;
        }
        let busy = false;
        let positionEdited = false;
        position.addEventListener('input', () => { positionEdited = true; });
        const command = async update => {
          if (busy) return;
          busy = true;
          refresh();
          try { await change(id, 'control', update(sharedState(id) ?? initial)); }
          finally { busy = false; refresh(); }
        };
        const toggle = button('video-player.pause', () => command(state => {
          const duration = followers.get(id)?.duration();
          const at = positionAt(state, Date.now(), Number.isFinite(duration) && duration > 0 ? duration : Infinity);
          const ended = Number.isFinite(duration) && duration > 0 && at >= duration;
          return playbackState(initial.url, ended ? 0 : at, ended ? false : !state.paused);
        }));
        const seek = button('video-player.seek', () => {
          const target = position.valueAsNumber;
          if (Number.isFinite(target) && target >= 0) {
            positionEdited = false;
            void command(state => playbackState(initial.url, target, state.paused));
          }
        });
        const retry = button('video-player.retryLocal', () => followers.get(id)?.retry());
        button('video-player.localControls', () => { dialog.closeDialog(); void operate(id, { localOnly: true }); });
        button('video-player.settings', () => { dialog.closeDialog(); open(id, { settings: true }); });
        const row = document.createElement('label');
        row.textContent = t('video-player.position');
        row.append(position);
        panel.append(status, row, buttons);
        function refresh() {
          const state = sharedState(id);
          const active = state?.url === initial.url;
          const duration = followers.get(id)?.duration();
          const at = active ? positionAt(state, Date.now(), Number.isFinite(duration) && duration > 0 ? duration : Infinity) : 0;
          const ended = Number.isFinite(duration) && duration > 0 && at >= duration;
          toggle.textContent = t(state?.paused || ended ? 'video-player.resume' : 'video-player.pause');
          toggle.disabled = seek.disabled = !active || busy;
          retry.disabled = !active;
          status.textContent = t(active ? 'video-player.active' : 'video-player.idle');
          if (!positionEdited && document.activeElement !== position) position.value = at.toFixed(1);
          if (Number.isFinite(duration) && duration > 0) position.max = String(duration);
        }
        refresh();
        if (dialog.openDialog('video-shared:' + id, t('video-player.title'), panel)) {
          const timer = setInterval(refresh, 500);
          dialog.onDialogClose(() => clearInterval(timer));
        }
      }
      // Keep the iframe in its original DOM position: moving it reloads playback.
      // Fullscreen promotes the existing wrapper to the browser top layer.
      async function operate(id, { direct = false, localOnly = false } = {}) {
        if (sharedState(id) && !localOnly) { sharedControls(id); return; }
        const screen = screens.get(id);
        const wrapper = screen?.element?.wrapper;
        if (wrapper) {
          exitOperation();
          const camera = context.render.camera;
          const target = screen.mesh.getWorldPosition(new THREE.Vector3());
          const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(screen.mesh.getWorldQuaternion(new THREE.Quaternion()));
          const tan = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2));
          const distance = Math.max(screen.size[1] / (2 * tan), screen.size[0] / (2 * tan * camera.aspect)) / 0.82;
          const exit = document.createElement('button');
          exit.className = 'btn display-operation-exit';
          exit.textContent = t('video-player.exitOperation');
          exit.onclick = exitOperation;
          document.body.append(exit);
          operating = { id, wrapper, exit, position: direct ? null : camera.position.clone(), rotation: direct ? null : camera.quaternion.clone() };
          if (!direct) {
            camera.position.copy(target).addScaledVector(normal, distance);
            camera.lookAt(target);
            camera.updateMatrixWorld();
          }
          screens.update();
          screens.setOperationClip(id, 'inset(100%)');
          wrapper.classList.add('display-operating');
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
              dialog.onDialogClose(() => { video.controls = false; video.remove(); followers.get(id)?.sync(true); });
            } else { video.controls = false; video.remove(); }
          } catch { video.controls = false; }
        }
      }
      function fullscreenChanged() {
        for (const id of screens.ids()) {
          const wrapper = screens.get(id)?.element?.wrapper;
          if (wrapper && document.fullscreenElement !== wrapper && !wrapper.contains(document.fullscreenElement)) wrapper.classList.remove('video-operating');
        }
      }
      document.addEventListener('fullscreenchange', fullscreenChanged);
      context.hooks.filter('camera:update', ok => ok && !operating);
      context.hooks.filter('input:command', ok => ok && !operating);
      context.hooks.filter('look:enabled', ok => ok && !operating);
      context.hooks.filter('input:move', move => operating ? { ...move, forward: 0, right: 0 } : move);
      context.hooks.filter('player:posture', ok => ok && !operating);
      context.hooks.filter('player:swing', ok => ok && !operating);
      context.hooks.filter('action:enabled', ok => ok && !operating);
      // Esc は優先度付きフック escape で受ける（メニューより手前で閉じる）
      context.hooks.filter('escape', done => done || (operating && (exitOperation(), true)), { priority: 10 });
      const ray = createMeshRay();
      const pointer = new THREE.Vector2();
      function opaqueHit(hit, screen) {
        if (hit.object === screen.mesh || !isShown(hit.object)) return false;
        if (!hit.object.isMesh || !(context.render.camera.layers.test(hit.object.layers) || hit.object.layers.isEnabled(BATCHED_LAYER))) return false;
        const material = Array.isArray(hit.object.material)
          ? hit.object.material[hit.face?.materialIndex ?? 0] : hit.object.material;
        return !!material && material.visible !== false && material.depthWrite !== false &&
          material.colorWrite !== false && (!material.transparent || material.opacity >= 0.95);
      }
      function blockedRay(screen, distance) {
        let root = screen.mesh;
        while (root.parent) root = root.parent;
        return ray.intersectObject(root, true).some(hit =>
          hit.distance < distance - 0.015 && opaqueHit(hit, screen));
      }
      function operableAt(ndc) {
        ray.setFromCamera(ndc, context.render.camera);
        const candidates = screens.ids().map(id => screens.get(id))
          .filter(screen => screen?.element?.interactive && isShown(screen.mesh));
        const hit = ray.intersectObjects(candidates.map(screen => screen.mesh), false)[0];
        if (!hit || hit.distance > 12) return null;
        return { screen: candidates.find(item => item.mesh === hit.object), distance: hit.distance };
      }
      // 遮る物の検査は部屋全体を調べるため、同じ画面を狙っている間は間隔を空ける
      const HOVER_CHECK_MS = 250;
      let hover = { screen: null, open: false, at: 0 };
      let hoverTimer = 0;
      context.onDispose?.(() => clearTimeout(hoverTimer));
      context.hooks.filter('input:hover', (state, at) => {
        // コントローラーで指す VR には、操作するWebページを写せない
        const free = at && !at.ray && !operating && (!state || state === 'aim') && !dialog.isOpen?.() && context.render.camera;
        const target = free ? operableAt(at) : null;
        if (!target) { hover.screen = null; return state; }
        const now = performance.now();
        if (hover.screen !== target.screen || now - hover.at >= HOVER_CHECK_MS) {
          hover = { screen: target.screen, open: !blockedRay(target.screen, target.distance), at: now };
        } else if (!hoverTimer) {
          // 静止中は描画が止まるため、省いた検査を後で行う
          hoverTimer = setTimeout(() => { hoverTimer = 0; context.invalidate?.(); }, HOVER_CHECK_MS);
        }
        return hover.open ? 'press' : state;
      });
      context.hooks.filter('input:primary-start', (handled, event) => {
        if (operating) return true;
        if (handled || event.ray || dialog.isOpen?.() || !context.render.camera) return handled;
        if (document.pointerLockElement) pointer.set(0, 0);
        else {
          const rect = event.target?.getBoundingClientRect?.();
          if (!rect?.width || !rect?.height) return handled;
          pointer.set((event.clientX - rect.left) / rect.width * 2 - 1,
            1 - (event.clientY - rect.top) / rect.height * 2);
        }
        const target = operableAt(pointer);
        if (!target || blockedRay(target.screen, target.distance)) return handled;
        const { screen } = target;
        if (document.pointerLockElement) document.exitPointerLock();
        void operate(screen.id, { direct: true });
        return true;
      });

      async function requestBrowse(id, initialUrl) {
        if (!screens.get(id)) return false;
        const media = mediaSource(initialUrl);
        if (media && media.kind !== 'video') return requestPlay(id, initialUrl);
        if (!(await requestStop(id))) return false;
        return mountBrowser(id, initialUrl);
      }
      function mountBrowser(id, initialUrl) {
        const m = monitor();
        if (m) return m.open(id, initialUrl, { t, mediaSource, onPlay: url => requestPlay(id, url) });
        const browser = createScreenBrowser(initialUrl, { t, mediaSource, onPlay: url => requestPlay(id, url) });
        if (!browser || !screens.showElement(id, browser.root, { interactive: true })) return false;
        playing.add(id);
        sources.set(id, browser.initial);
        return true;
      }
      function browse(id, initialUrl) {
        if (!screens.get(id)) return false;
        if (!sharedVideos.has(id)) { stopLocal(id); return mountBrowser(id, initialUrl); }
        void requestBrowse(id, initialUrl);
        return true;
      }

      function open(id, { title, settings = false } = {}) {
        const screen = screens.get(id);
        if (!settings && screen && (sharedState(id) || !screen.video)) {
          if (sharedState(id) || screen.element) void operate(id);
          else void requestBrowse(id, '').then(ok => { if (ok) void operate(id); });
          return;
        }
        const panel = document.createElement('form');
        panel.className = 'video-player-form display-panel';
        const preview = document.createElement('p');
        preview.setAttribute('aria-live', 'polite');
        const label = document.createElement('label');
        label.textContent = t('video-player.url');
        const url = document.createElement('input');
        url.type = 'url';
        url.required = false;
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
        buttons.className = 'video-player-buttons display-current-actions';
        const start = document.createElement('button');
        start.type = 'submit';
        start.className = 'btn';
        start.textContent = t('video-player.play');
        const end = document.createElement('button');
        end.type = 'button';
        end.className = 'btn';
        end.textContent = t('video-player.stop');
        function refresh() {
          const screen = screens.get(id);
          const active = playing.has(id) || !!screen?.video || !!screen?.element;
          end.disabled = !active;
          reload.disabled = !playing.has(id);
          controls.disabled = !screen?.element && !playing.has(id);
          status.textContent = t(active ? 'video-player.active' : 'video-player.idle');
          status.dataset.active = String(active);
          buttons.hidden = !active;
        }
        panel.onsubmit = async event => {
          event.preventDefault();
          if (!(await requestPlay(id, url.value))) { status.textContent = t('video-player.failed'); return; }
          refresh();
          dialog.closeDialog();
        };
        end.onclick = async () => { if (await requestBrowse(id, '')) refresh(); };
        const reload = document.createElement('button');
        reload.type = 'button';
        reload.className = 'btn';
        reload.textContent = t('video-player.reload');
        reload.onclick = () => { const state = sharedState(id); if (state) mount(id, state.url, true); else if (sources.has(id)) mount(id, sources.get(id), false); refresh(); };
        const controls = document.createElement('button');
        controls.type = 'button';
        controls.className = 'btn';
        controls.textContent = t('video-player.controls');
        controls.onclick = () => { dialog.closeDialog(); void operate(id); };
        const browser = document.createElement('button');
        browser.type = 'button';
        browser.className = 'btn';
        browser.textContent = t('video-player.browser');
        browser.onclick = async () => { if (await requestBrowse(id, url.value)) dialog.closeDialog(); else status.textContent = t('video-player.failed'); };
        const share = document.createElement('button');
        share.type = 'button';
        share.className = 'btn';
        share.textContent = t('video-player.share');
        share.disabled = !navigator.mediaDevices?.getDisplayMedia || !monitor()?.shareScreen;
        share.onclick = async () => {
          const m = monitor();
          if (!m || !(await requestStop(id))) return;
          dialog.closeDialog();
          await m.shareScreen(id);
        };
        const remote = document.createElement('select');
        remote.setAttribute('aria-label', t('video-player.remote'));
        function refreshRemote() {
          const selected = remote.value;
          const ids = monitor()?.remoteScreens() ?? [];
          remote.replaceChildren(new Option(t('video-player.remote'), ''));
          for (const id of ids) remote.add(new Option(id, id));
          if (ids.includes(selected)) remote.value = selected;
          remote.disabled = !ids.length;
        }
        remote.onchange = async () => {
          if (!remote.value) return;
          const peerId = remote.value;
          if (!(await requestStop(id))) return;
          if (monitor()?.showRemote(id, peerId)) dialog.closeDialog();
        };
        refreshRemote();
        const timer = setInterval(refreshRemote, 1000);
        function section(key, ...children) {
          const field = document.createElement('fieldset');
          field.className = 'display-section';
          const legend = document.createElement('legend');
          legend.textContent = t(key);
          field.append(legend, ...children);
          return field;
        }
        buttons.append(controls, reload, end);
        const launcher = document.createElement('div');
        launcher.className = 'display-launcher';
        function tile(button, icon, description) {
          const title = button.textContent;
          const symbol = document.createElement('i');
          symbol.className = 'fa-solid ' + icon;
          symbol.setAttribute('aria-hidden', 'true');
          const name = document.createElement('strong');
          name.textContent = title;
          const detail = document.createElement('small');
          detail.textContent = t(description);
          button.classList.add('display-tile');
          button.replaceChildren(symbol, name, detail);
          return button;
        }
        launcher.append(
          tile(browser, 'fa-globe', 'video-player.browserDescription'),
          tile(start, 'fa-circle-play', 'video-player.videoDescription'),
          tile(share, 'fa-desktop', 'video-player.shareDescription')
        );
        status.className = 'display-status';
        panel.append(
          status, buttons,
          section('video-player.webSource', label, preview, launcher),
          section('video-player.captureSource', remote)
        );
        refresh();
        if (dialog.openDialog(`video-player:${id}`, title ?? t('video-player.displayTitle'), panel)) {
          dialog.onDialogClose(() => clearInterval(timer));
        } else clearInterval(timer);
      }

      const hasVisiblePlayback = () => [...playing].some(id => {
        if (!isShown(screens.get(id)?.mesh)) return false;
        const video = videos.get(id);
        if (video) return !video.paused;
        const state = sharedState(id);
        // Third-party iframe playback has no native paused state; keep it
        // rendering while its screen is visible rather than risk freezing it.
        return state ? !state.paused : Boolean(screens.get(id)?.element);
      });
      let lastSync = 0;
      // Lifecycle cleanup and shared-media synchronization do not need rendered
      // frames. Keep them on the simulation clock so hidden screens are cleaned
      // up even when visible playback is no longer keeping the Animation Loop awake.
      context.hooks.on('simulation:tick', () => {
        const now = Date.now();
        if (operating && (!operating.wrapper.isConnected || !isShown(screens.get(operating.id)?.mesh))) exitOperation();
        for (const id of playing) if (!isShown(screens.get(id)?.mesh)) { stopLocal(id); sources.delete(id); }
        for (const id of sharedVideos.keys()) {
          const state = sharedState(id);
          if (state && !playing.has(id) && isShown(screens.get(id)?.mesh)) mount(id, state.url, true);
        }
        if (now - lastSync >= 3000) {
          lastSync = now;
          for (const [id, follower] of followers) if (operating?.id !== id && !videos.get(id)?.controls) follower.sync();
        }
      });
      // A visible playing screen needs a rendered frame to refresh its video texture.
      context.hooks.on('frame', () => {}, { active: hasVisiblePlayback });
      context.onDispose(() => {
        exitOperation();
        document.removeEventListener('fullscreenchange', fullscreenChanged);
        for (const id of [...playing]) stopLocal(id);
        sharedVideos.clear();
        sources.clear();
      });
      return { open, play, stop, browse, requestPlay, requestStop, enableSharedVideo };
    }
  };
}
