// 動画プレーヤー。screen プラグインの画面に、YouTube の動画か、HTTPS の動画ファイル（MP4 など）を映す。
// 画面が表示されなくなった（エリアを離れた）ときは、再生を止めて画面を戻す。
//
// 戻り値の API
//   open(screenId, { title? }): URL を入力するダイアログを開く
//   play(screenId, url): 再生する。URL が使えなければ false を返す
//   stop(screenId): 止めて画面を戻す
import { mediaSource } from './media-source.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };
export { mediaSource };

const isShown = (object) => {
  for (let o = object; o; o = o.parent) if (!o.visible) return false;
  return true;
};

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

      function stop(id) {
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
        if (source.kind === 'youtube') {
          const frame = document.createElement('iframe');
          frame.src = source.url;
          frame.title = 'YouTube';
          frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
          frame.referrerPolicy = 'strict-origin-when-cross-origin';
          Object.assign(frame.style, { width: '100%', height: '100%', border: '0' });
          screens.showElement(id, frame);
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
          stop(id);
          showToast?.(t('video-player.failed'));
        });
        return true;
      }

      function open(id, { title } = {}) {
        const panel = document.createElement('div');
        const url = document.createElement('input');
        url.type = 'url';
        url.placeholder = t('video-player.placeholder');
        const start = document.createElement('button');
        start.textContent = t('video-player.play');
        start.onclick = () => {
          if (!play(id, url.value)) showToast?.(t('video-player.failed'));
        };
        const end = document.createElement('button');
        end.textContent = t('video-player.stop');
        end.onclick = () => stop(id);
        panel.append(url, start, end);
        dialog.openDialog(`video-player:${id}`, title ?? t('video-player.title'), panel);
      }

      context.on('frame', () => {
        for (const id of playing) if (!isShown(screens.get(id)?.mesh)) stop(id);
      });
      return { open, play, stop };
    }
  };
}
