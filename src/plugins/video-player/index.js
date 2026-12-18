// 動画プレーヤー。screen プラグインの画面に、YouTube の動画か、HTTPS の動画ファイル（MP4 など）を映す。
// 画面が表示されなくなった（エリアを離れた）ときは、再生を止めて画面を戻す。
//
// 戻り値の API
//   open(screenId, { title? }): URL を入力するダイアログを開く
//   play(screenId, url): 再生する。URL が使えなければ false を返す
//   stop(screenId): 止めて画面を戻す
import * as THREE from 'three';
import { createScreenBrowser } from '../monitor/browser.js';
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
      const sharedVideos = new Map();
      const sharedOff = new Map();
      const playback = new Map();
      const applying = new Set();
      const authorities = new Set();
      function publishPlayback(id, video) {
        const url = sharedVideos.get(id);
        if (!url || !playing.has(id) || applying.has(id) || video.readyState < 1) return;
        authorities.add(id);
        playback.set(id, { url, position: video.currentTime, paused: video.paused, at: Date.now() });
      }
      function applyPlayback(id) {
        const state = playback.get(id), video = videos.get(id);
        if (!state || state.url !== sharedVideos.get(id) || !playing.has(id) || !video || video.readyState < 1 || mediaSource(state.url)?.kind !== 'video') return;
        const target = Math.min(Number.isFinite(video.duration) ? video.duration : Infinity,
          state.position + (state.paused ? 0 : Math.max(0, Math.min(86400, (Date.now() - state.at) / 1000))));
        applying.add(id);
        if (Math.abs(video.currentTime - target) > 0.75) video.currentTime = target;
        if (state.paused) video.pause();
        else if (video.paused) video.play().catch(() => {});
        setTimeout(() => applying.delete(id), 500);
      }
      function enableSharedVideo(id) {
        if (sharedOff.has(id)) return;
        const offPlayback = context.shared.define('video-player.' + id + '.playback', {
          read: () => playback.get(id) ?? null,
          validate: value => value === null || (typeof value?.url === 'string' && value.url.length <= 2048 &&
            safeSource(value.url) === value.url && Number.isFinite(value.position) && value.position >= 0 &&
            value.position <= 864000 && typeof value.paused === 'boolean' && Number.isFinite(value.at)),
          apply: value => {
            authorities.delete(id);
            playback.set(id, value);
            applyPlayback(id);
          }
        });
        context.onDispose(offPlayback);
        sharedOff.set(id, context.shared.define('video-player.' + id + '.source', {
          read: () => sharedVideos.get(id) ?? null,
          validate: value => value === null || (typeof value === 'string' && value.length <= 2048 && safeSource(value) === value),
          apply: value => {
            sharedVideos.set(id, value);
            if (value === null) { stop(id, false); sources.delete(id); }
            else if (isShown(screens.get(id)?.mesh)) play(id, value, false);
          }
        }));
      }
      function safeSource(value) {
        const source = mediaSource(value);
        if (!source) return null;
        const url = new URL(source.url);
        return source.kind !== 'video' || (!url.search && !url.hash) ? source.url : null;
      }
      let operating = null;
      function exitOperation() {
        if (!operating) return;
        operating.wrapper.classList.remove('display-operating');
        screens.setOperationClip(operating.id, null);
        operating.exit.remove();
        if (operating.position) {
          context.camera.position.copy(operating.position);
          context.camera.quaternion.copy(operating.rotation);
        }
        operating = null;
        window.focus();
      }

      function stop(id, publish = true) {
        if (publish && sharedOff.has(id)) { sharedVideos.set(id, null); playback.delete(id); authorities.delete(id); }
        if (operating?.id === id) exitOperation();
        sessions.delete(id);
        const video = videos.get(id);
        if (video) {
          video.pause();
          video.removeAttribute('src');
          video.load();
        }
        if (playing.delete(id)) screens.clear(id);
      }

      function play(id, text, publish = true) {
        const source = mediaSource(text);
        if (!source || !screens.get(id)) return false;
        context.plugin('monitor')?.close(id);
        stop(id, false);
        if (publish && sharedOff.has(id)) { sharedVideos.set(id, safeSource(text)); playback.delete(id); authorities.add(id); }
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
          video.addEventListener('loadedmetadata', () => {
            if (authorities.has(id)) publishPlayback(id, video);
            else applyPlayback(id);
          });
          for (const event of ['play', 'pause', 'seeked', 'ended']) {
            video.addEventListener(event, () => {
              if (authorities.has(id) || video.controls) publishPlayback(id, video);
            });
          }
        }
        video.src = source.url;
        screens.showVideo(id, video);
        if (publish || !playback.get(id)?.paused) video.play().catch(() => {
          if (sessions.get(id) !== session) return;
          showToast?.(t('video-player.failed'));
        });
        return true;
      }

      // Keep the iframe in its original DOM position: moving it reloads playback.
      // Fullscreen promotes the existing wrapper to the browser top layer.
      async function operate(id, { direct = false } = {}) {
        const screen = screens.get(id);
        const wrapper = screen?.element?.wrapper;
        if (wrapper) {
          exitOperation();
          const camera = context.camera;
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
          if (video.paused && playback.get(id)?.paused === false) video.play().catch(() => {});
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
      function escapeOperation(event) {
        if (operating && event.key === 'Escape') { event.preventDefault(); exitOperation(); }
      }
      window.addEventListener('keydown', escapeOperation);
      const ray = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      function opaqueHit(hit, screen) {
        if (hit.object === screen.mesh || !isShown(hit.object)) return false;
        if (!hit.object.isMesh || !context.camera.layers.test(hit.object.layers)) return false;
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
      context.hooks.filter('input:primary-start', (handled, event) => {
        if (operating) return true;
        if (handled || dialog.isOpen?.() || !context.camera) return handled;
        if (document.pointerLockElement) pointer.set(0, 0);
        else {
          const rect = event.target?.getBoundingClientRect?.();
          if (!rect?.width || !rect?.height) return handled;
          pointer.set((event.clientX - rect.left) / rect.width * 2 - 1,
            1 - (event.clientY - rect.top) / rect.height * 2);
        }
        ray.setFromCamera(pointer, context.camera);
        const candidates = screens.ids().map(id => screens.get(id))
          .filter(screen => screen?.element?.interactive && isShown(screen.mesh));
        const hit = ray.intersectObjects(candidates.map(screen => screen.mesh), false)[0];
        if (!hit || hit.distance > 12) return handled;
        const screen = candidates.find(item => item.mesh === hit.object);
        if (!screen || blockedRay(screen, hit.distance)) return handled;
        if (document.pointerLockElement) document.exitPointerLock();
        void operate(screen.id, { direct: true });
        return true;
      });

      function browse(id, initialUrl) {
        if (!screens.get(id)) return false;
        const monitor = context.plugin('monitor');
        if (monitor) {
          stop(id);
          return monitor.open(id, initialUrl, { t, mediaSource, onPlay: url => play(id, url) });
        }
        const browser = createScreenBrowser(initialUrl, { t, mediaSource, onPlay: url => play(id, url) });
        if (!browser) return false;
        stop(id);
        if (!screens.showElement(id, browser.root, { interactive: true })) return false;
        playing.add(id);
        sources.set(id, browser.initial);
        return true;
      }

      function open(id, { title, settings = false } = {}) {
        const screen = screens.get(id);
        if (!settings && screen && !screen.video) {
          if (screen.element || browse(id, '')) {
            void operate(id);
            return;
          }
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
        panel.onsubmit = event => {
          event.preventDefault();
          if (!play(id, url.value)) { status.textContent = t('video-player.failed'); return; }
          refresh();
          dialog.closeDialog();
        };
        end.onclick = () => { context.plugin('monitor')?.close(id); stop(id); browse(id, ''); refresh(); };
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
        browser.onclick = () => { if (browse(id, url.value)) dialog.closeDialog(); else status.textContent = t('video-player.failed'); };
        const share = document.createElement('button');
        share.type = 'button';
        share.className = 'btn';
        share.textContent = t('video-player.share');
        share.disabled = !navigator.mediaDevices?.getDisplayMedia || !context.plugin('monitor')?.shareScreen;
        share.onclick = async () => {
          const monitor = context.plugin('monitor');
          if (!monitor) return;
          stop(id);
          dialog.closeDialog();
          await monitor.shareScreen(id);
        };
        const remote = document.createElement('select');
        remote.setAttribute('aria-label', t('video-player.remote'));
        function refreshRemote() {
          const selected = remote.value;
          const ids = context.plugin('monitor')?.remoteScreens() ?? [];
          remote.replaceChildren(new Option(t('video-player.remote'), ''));
          for (const id of ids) remote.add(new Option(id, id));
          if (ids.includes(selected)) remote.value = selected;
          remote.disabled = !ids.length;
        }
        remote.onchange = () => {
          if (!remote.value) return;
          const peerId = remote.value;
          stop(id);
          if (context.plugin('monitor')?.showRemote(id, peerId)) dialog.closeDialog();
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

      let lastSync = 0;
      context.on('frame', () => {
        if (Date.now() - lastSync >= 5000) {
          lastSync = Date.now();
          for (const id of authorities) {
            const video = videos.get(id);
            if (video && !video.paused) publishPlayback(id, video);
          }
        }
        if (operating && (!operating.wrapper.isConnected || !isShown(screens.get(operating.id)?.mesh))) exitOperation();
        for (const id of playing) if (!isShown(screens.get(id)?.mesh)) { stop(id, false); sources.delete(id); }
        for (const [id, value] of sharedVideos) {
          if (value && !playing.has(id) && isShown(screens.get(id)?.mesh) && sources.get(id) !== value) play(id, value, false);
        }
      });
      context.onDispose(() => { exitOperation(); window.removeEventListener('keydown', escapeOperation); document.removeEventListener('fullscreenchange', fullscreenChanged); for (const id of [...playing]) stop(id); videos.clear(); sources.clear(); for (const off of sharedOff.values()) off(); sharedOff.clear(); playback.clear(); authorities.clear(); });
      return { open, play, stop, browse, enableSharedVideo };
    }
  };
}
