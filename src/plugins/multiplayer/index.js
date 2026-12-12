// マルチプレイのプラグイン。options は createMultiplayer と同じ（multiplayer.js の先頭に一覧がある）。
// 戻り値の API: update(dt)（毎フレーム呼ぶ）・locks（共有のロック）・flush(key)・isConnected()・
// isSeatOccupied(seat)・memberLabel(id)・members()・shareScreen(stream)・openPanel()・isPanelOpen()・leave()
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import { createMultiplayer } from './multiplayer.js';

export const lang = { ja_jp, en_us };
export { createMultiplayer };

export default function multiplayer(options) {
  return {
    id: 'multiplayer',
    setup(context) {
      return createMultiplayer({ t: context.t, ...options, host: { hooks: context.hooks, shared: context.shared } });
    }
  };
}
