// モニターのプラグイン（設定と URL の扱い）。画面の表示は移行中のため、利用する側にある
import { mergeConfig } from '../../config.js';
import { EntityObject } from '../../world/entity/entity-object.js';
import defaults from './config.json' with { type: 'json' };

export { defaults };
export { normalizeUrl, youtubeEmbedUrl } from './monitor-url.js';

export function monitorConfig(config = {}) {
  return mergeConfig(defaults, config);
}

export { createScreenBrowser } from '../video-player/browser.js';
import { createScreenBrowser } from '../video-player/browser.js';
import { mediaSource } from '../video-player/media-source.js';

// 共有できる URL だけを返す。署名付きの URL などを配らないため、動画サイト以外では検索文字列とハッシュを断る
export function sharedUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    const source = mediaSource(value);
    if (source && source.kind !== 'video') return source.url;
    return !url.search && !url.hash ? url.href : null;
  } catch { return null; }
}

// 参加者へ共有した URL。null なら共有していない
export class SharedPage extends EntityObject {
  static state = { url: null };
  static actions = { share: { accepts: url => url === null || sharedUrl(url) === url, reach: Infinity } };
  share(_player, url) { this.state.url = url; }
}

export default function monitor(options = {}) {
  return {
    id: 'monitor',
    requires: ['screen'],
    setup(context) {
      const screens = context.plugin('screen');
      const owned = new Map();
      const pages = new Map(); // 画面の id → { page, shown, remove }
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
          onShare: pages.has(id) ? async (url) => {
            const source = mediaSource(url);
            if (source && source.kind !== 'video' && player) return player.requestPlay(id, url);
            const safe = sharedUrl(url);
            return !!safe && share(id, safe);
          } : null,
          onUnshare: pages.has(id) ? () => share(id, null) : null,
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
      // 自分が共有した画面は、すでに表示されている。shown に控えて、開き直さない
      async function share(id, url) {
        const entry = pages.get(id);
        if (!entry) return false;
        entry.shown = url;
        return (await context.entities.perform(entry.page, 'share', url)).ok;
      }
      function enableSharedUrl(id) {
        if (pages.has(id)) return;
        const page = new SharedPage();
        const entry = { page, shown: null };
        entry.remove = context.entities.place('monitor.' + id, page, {
          onChange: () => {
            const { url } = page.state;
            if (url === entry.shown) return;
            entry.shown = url;
            if (url) open(id, url);
            else close(id);
          }
        });
        pages.set(id, entry);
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
        for (const { remove } of pages.values()) remove();
        pages.clear();
      });
      return { open, close, enableSharedUrl, unshareUrl: id => { void share(id, null); }, shareScreen, showRemote, remoteScreens: () => [...remoteStreams.keys()] };
    }
  };
}
