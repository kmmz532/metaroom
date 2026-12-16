// マルチプレイのプラグイン。options は createMultiplayer と同じ（multiplayer.js の先頭に一覧がある）。
// scene・camera・player を省略すると、context の scene・camera と、context.player の group を使う。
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
      // プレイヤーは後から作られることがあるため、使うときに context.player から引く
      const player = {
        get position() {
          return context.player.group.position;
        },
        get rotation() {
          return context.player.group.rotation;
        }
      };
      const api = createMultiplayer({
        t: context.t,
        scene: context.scene,
        camera: context.camera,
        player,
        ...options,
        host: { hooks: context.hooks, shared: context.shared }
      });
      context.onDispose(api.dispose);
      return api;
    }
  };
}
