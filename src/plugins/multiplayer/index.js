// マルチプレイのプラグイン。createPlayer の後に登録する。
// アバター・送る姿勢・参加者の動かし方・座席・部屋・毎フレームの更新は createPlayer の戻り値（context.player）と、
// チャットの表示は chat プラグイン（あれば）とつなぐ。
// options は createMultiplayer と同じ（multiplayer.js の先頭に一覧がある）。指定した項目は既定のものを置き換える。
// 戻り値の API: isConnected()・isHost()・selfId()・selfName()・hostId()・inviteUrl()・isSeatOccupied(seat)・hostCharacter(id, read)・memberLabel(id)・members()・
// shareScreen(stream)・openPanel()・isPanelOpen()・leave()
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };
import { connectPlayer, playerOptions } from './local-player.js';
import { createMultiplayer } from './multiplayer.js';

export const lang = { ja_jp, en_us };
export { createMultiplayer };

export default function multiplayer(options = {}) {
  return {
    id: 'multiplayer',
    lang,
    optional: ['chat'],
    hooks: [
      'multiplayer:action',
      'multiplayer:event',
      'multiplayer:footstep',
      'multiplayer:leave',
      'multiplayer:locate',
      'multiplayer:member-join',
      'multiplayer:member-leave',
      'multiplayer:names',
      'multiplayer:receive-action',
      'multiplayer:remote-visible',
      'multiplayer:remotes',
      'multiplayer:screen',
      'multiplayer:send',
      'multiplayer:send-action',
      'multiplayer:send-to',
      'multiplayer:session-close',
      'multiplayer:session-open',
      'multiplayer:state-received'
    ],
    setup(context) {
      const { player } = context;
      if (!player) throw new Error('multiplayer プラグインは createPlayer の後に登録してください');
      const chat = context.plugin('chat', { optional: true });
      const { update, updateNetwork, entityTransport, ...api } = createMultiplayer({
        t: context.t,
        scene: context.render.scene,
        camera: context.render.camera,
        player: player.group,
        ...playerOptions(player),
        chat: chat && {
          show: chat.overlay.show,
          bubble: chat.bubbles.show,
          setName: chat.bubbles.setName,
          removeBubble: chat.bubbles.remove
        },
        toolbar: context.ui?.frame,
        ...options,
        independentNetwork: true,
        host: { hooks: context.hooks, registries: { register: context.register } }
      });
      context.hooks.on('simulation:tick', (dt,info) => {
        try { updateNetwork(dt,info); } catch (error) { console.warn('Multiplayer network update failed', error); }
      });
      context.onDispose(api.dispose);
      const entities = context.entities?.connect(entityTransport);
      if (entities) {
        entityTransport.onReceive(entities.receive);
        context.onDispose(entities.dispose);
      }
      connectPlayer(context, player, { update, isSeatOccupied: api.isSeatOccupied });
      return api;
    }
  };
}
