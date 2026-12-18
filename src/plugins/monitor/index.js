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
      const captures = new Map();
      function close(id) {
        const stream = captures.get(id);
        if (stream) {
          captures.delete(id);
          if (screens.get(id)?.video?.element?.srcObject === stream) screens.clear(id);
          for (const track of stream.getTracks()) track.stop();
        }
        if (screens.get(id)?.element?.wrapper?.contains(owned.get(id))) screens.clear(id);
        owned.delete(id);
      }
      function open(id, url) {
        if (!screens.get(id)) return false;
        const browser = createScreenBrowser(url, {
          t: options.t ?? context.t,
          mediaSource: options.mediaSource ?? ((value) => {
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
        captures.set(id, stream);
        screens.showVideo(id, stream);
        for (const track of stream.getVideoTracks()) track.addEventListener('ended', () => {
          if (captures.get(id) === stream) close(id);
        }, { once: true });
        return true;
      }
      context.onDispose(() => { for (const id of new Set([...owned.keys(), ...captures.keys()])) close(id); });
      return { open, close, shareScreen };
    }
  };
}
