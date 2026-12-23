// モニターのプラグイン（設定と URL の扱い）。画面の表示は移行中のため、利用する側にある
import { mergeConfig } from '../../config.js';
import defaults from './config.json' with { type: 'json' };

export { defaults };
export { normalizeUrl, youtubeEmbedUrl } from './monitor-url.js';

export function monitorConfig(config = {}) {
  return mergeConfig(defaults, config);
}

export { createScreenBrowser } from './browser.js';
import { createScreenBrowser } from './browser.js';
import { mediaSource } from '../video-player/media-source.js';

export default function monitor(options = {}) {
  return {
    id: 'monitor',
    requires: ['screen'],
    setup(context) {
      const screens = context.plugin('screen');
      const owned = new Map();
      const sharedUrls = new Map();
      const sharedOff = new Map();
      const captures = new Map();
      const pendingCaptures = new Map();
      let disposed = false;
      const remoteStreams = new Map();
      const remoteDisplays = new Map();
      const multiplayer = () => context.plugin('multiplayer', { optional: true });
      function close(id) {
        pendingCaptures.delete(id);
        const peerId = remoteDisplays.get(id);
        if (peerId !== undefined) {
          remoteDisplays.delete(id);
          if (screens.get(id)?.video?.element?.srcObject === remoteStreams.get(peerId)) screens.clear(id);
        }
        const stream = captures.get(id);
        if (stream) {
          captures.delete(id);
          multiplayer()?.shareScreen?.(null);
          if (screens.get(id)?.video?.element?.srcObject === stream) screens.clear(id);
          for (const track of stream.getTracks()) track.stop();
        }
        if (screens.get(id)?.element?.wrapper?.contains(owned.get(id))) screens.clear(id);
        owned.delete(id);
      }
      function open(id, url, overrides = {}) {
        if (!screens.get(id)) return false;
        const player = context.plugin('video-player', { optional: true });
        const browser = createScreenBrowser(url, {
          t: overrides.t ?? options.t ?? context.t,
          onShare: sharedOff.has(id) ? async (url) => {
            const source = mediaSource(url);
            if (source && source.kind !== 'video' && player) return player.requestPlay(id, url);
            const safe = sharedUrl(url);
            if (safe) sharedUrls.set(id, safe);
            return !!safe;
          } : null,
          onUnshare: sharedOff.has(id) ? () => sharedUrls.set(id, null) : null,
          onCapture: navigator.mediaDevices?.getDisplayMedia ? () => shareScreen(id) : null,
          onPlay: overrides.onPlay ?? (player ? url => player.requestPlay(id, url) : undefined),
          mediaSource: overrides.mediaSource ?? options.mediaSource ?? mediaSource
        });
        if (!browser) return false;
        close(id);
        if (!screens.showElement(id, browser.root, { interactive: true })) return false;
        owned.set(id, browser.root);
        return true;
      }
      function sharedUrl(value) {
        if (typeof value !== 'string' || value.length > 2048) return null;
        try {
          const url = new URL(value);
          if (url.protocol !== 'https:' || url.username || url.password) return null;
          const source = mediaSource(value);
          if (source && source.kind !== 'video') return source.url;
          return !url.search && !url.hash ? url.href : null;
        } catch { return null; }
      }
      function enableSharedUrl(id) {
        if (sharedOff.has(id)) return;
        sharedOff.set(id, context.shared.define('monitor.' + id + '.url', {
          read: () => sharedUrls.get(id) ?? null,
          validate: value => value === null || sharedUrl(value) === value,
          apply: value => {
            if ((sharedUrls.get(id) ?? null) === value) return;
            sharedUrls.set(id, value);
            if (value) open(id, value);
            else close(id);
          }
        }));
      }
      async function shareScreen(id) {
        if (!screens.get(id) || !navigator.mediaDevices?.getDisplayMedia) return false;
        const request = Symbol(id);
        pendingCaptures.set(id, request);
        let stream;
        try { stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }); }
        catch {
          if (pendingCaptures.get(id) === request) pendingCaptures.delete(id);
          return false;
        }
        if (disposed || pendingCaptures.get(id) !== request || !screens.get(id)) {
          for (const track of stream.getTracks()) track.stop();
          return false;
        }
        close(id);
        for (const other of [...captures.keys()]) close(other);
        if (!screens.showVideo(id, stream)) {
          for (const track of stream.getTracks()) track.stop();
          return false;
        }
        captures.set(id, stream);
        multiplayer()?.shareScreen?.(stream);
        for (const track of stream.getVideoTracks()) track.addEventListener('ended', () => {
          if (captures.get(id) === stream) {
            close(id);
            if (!disposed && screens.get(id)) open(id, '', { onPlay: url => context.plugin('video-player', { optional: true })?.requestPlay(id, url) ?? false });
          }
        }, { once: true });
        return true;
      }
      function showRemote(id, peerId) {
        const stream = remoteStreams.get(peerId);
        if (!stream || !screens.get(id)) return false;
        close(id);
        screens.showVideo(id, stream);
        remoteDisplays.set(id, peerId);
        return true;
      }
      context.hooks.on('multiplayer:screen', ({ id, stream }) => {
        if (stream) remoteStreams.set(id, stream);
        for (const [screenId, peerId] of remoteDisplays) {
          if (peerId !== id) continue;
          if (stream) screens.showVideo(screenId, stream);
          else {
            close(screenId);
            if (!disposed && screens.get(screenId)) open(screenId, '', { onPlay: url => context.plugin('video-player', { optional: true })?.requestPlay(screenId, url) ?? false });
          }
        }
        if (!stream) remoteStreams.delete(id);
      });
      context.onDispose(() => {
        disposed = true;
        pendingCaptures.clear();
        for (const id of new Set([...owned.keys(), ...captures.keys(), ...remoteDisplays.keys()])) close(id);
        remoteStreams.clear();
        for (const off of sharedOff.values()) off();
        sharedOff.clear();
      });
      return { open, close, enableSharedUrl, unshareUrl: id => { if (sharedOff.has(id)) sharedUrls.set(id, null); }, shareScreen, showRemote, remoteScreens: () => [...remoteStreams.keys()] };
    }
  };
}
