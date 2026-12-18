// モニターのプラグイン（設定と URL の扱い）。画面の表示は移行中のため、利用する側にある
import { mergeConfig } from '../../config.js';
import defaults from './config.json';

export { defaults };
export { normalizeUrl, youtubeEmbedUrl } from './monitor-url.js';

export function monitorConfig(config = {}) {
  return mergeConfig(defaults, config);
}

export { createScreenBrowser } from './browser.js';
import { createScreenBrowser } from './browser.js';
import { youtubeEmbedUrl } from './monitor-url.js';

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
      const remoteStreams = new Map();
      const remoteDisplays = new Map();
      const multiplayer = () => context.plugin('multiplayer');
      function close(id) {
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
        const browser = createScreenBrowser(url, {
          t: overrides.t ?? options.t ?? context.t,
          onShare: sharedOff.has(id) ? (url) => { if (validSharedUrl(url)) sharedUrls.set(id, url); } : null,
          mediaSource: overrides.mediaSource ?? options.mediaSource ?? ((value) => {
            const embed = youtubeEmbedUrl(value);
            return embed ? { kind: 'youtube', url: embed } : null;
          })
        });
        if (!browser) return false;
        close(id);
        if (!screens.showElement(id, browser.root, { interactive: true })) return false;
        owned.set(id, browser.root);
        return true;
      }
      function validSharedUrl(value) {
        if (typeof value !== 'string' || value.length > 2048) return false;
        try {
          const url = new URL(value);
          return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
        } catch { return false; }
      }
      function enableSharedUrl(id) {
        if (sharedOff.has(id)) return;
        sharedOff.set(id, context.shared.define('monitor.' + id + '.url', {
          read: () => sharedUrls.get(id) ?? null,
          validate: value => value === null || validSharedUrl(value),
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
        let stream;
        try { stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }); }
        catch { return false; }
        if (!screens.get(id)) {
          for (const track of stream.getTracks()) track.stop();
          return false;
        }
        close(id);
        for (const other of [...captures.keys()]) close(other);
        captures.set(id, stream);
        multiplayer()?.shareScreen?.(stream);
        screens.showVideo(id, stream);
        for (const track of stream.getVideoTracks()) track.addEventListener('ended', () => {
          if (captures.get(id) === stream) close(id);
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
      context.on('multiplayer:screen', ({ id, stream }) => {
        if (stream) remoteStreams.set(id, stream);
        for (const [screenId, peerId] of remoteDisplays) {
          if (peerId !== id) continue;
          if (stream) screens.showVideo(screenId, stream);
          else close(screenId);
        }
        if (!stream) remoteStreams.delete(id);
      });
      context.onDispose(() => {
        for (const id of new Set([...owned.keys(), ...captures.keys(), ...remoteDisplays.keys()])) close(id);
        remoteStreams.clear();
        for (const off of sharedOff.values()) off();
        sharedOff.clear();
      });
      return { open, close, enableSharedUrl, shareScreen, showRemote, remoteScreens: () => [...remoteStreams.keys()] };
    }
  };
}
