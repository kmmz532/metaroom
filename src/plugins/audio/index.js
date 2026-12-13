// 効果音と足音のプラグイン。自分の足音（player:footstep）と参加者の足音（multiplayer:footstep）を鳴らす。
//   effects: { 名前: { gain, url } }。url を省略すると、素材 audio/<名前> を使用する（context.assets）
//   footsteps: 足音の URL の配列。省略すると、素材 audio/footstep-1・audio/footstep-2… を使用する
//   volumeKey: 全体の音量を保存する名前（prefs.js）
//   settings: 設定画面に「サウンド」（音量）を加えるか（既定 true）/ testSound: 音量を変えたときに鳴らす効果音の名前
// 戻り値の API:
//   playSfx(name, { delay, at, share, spatial }): 効果音を鳴らす。at（{ x, y, z }）を渡すと、マルチプレイの参加者にも
//     その位置の音として鳴らす（share: false で送らない）。spatial（{ gain, pan }）で自分の画面での音量と左右を変える
//   playFootstep(run, side, { gain, pan })・volume()・setVolume(value)
import { createAudio } from '../../audio.js';

export default function audio({ effects = {}, footsteps, settings = true, testSound = null, ...options } = {}) {
  return {
    id: 'audio',
    setup(context) {
      const { hooks, assets } = context;
      const asset = (name) => assets?.url?.(`audio/${name}`) ?? null;
      const resolvedEffects = Object.fromEntries(
        Object.entries(effects)
          .map(([name, effect]) => [name, { ...effect, url: effect.url ?? asset(name) }])
          .filter(([, effect]) => effect.url)
      );
      const steps =
        footsteps ?? (assets?.names?.('audio/footstep-') ?? []).map((name) => assets.url(name)).filter(Boolean);
      const base = createAudio({ ...options, effects: resolvedEffects, footsteps: steps });
      hooks.on('player:footstep', (run, side) => base.playFootstep(run, side));
      hooks.on('multiplayer:footstep', (run, side, spatial) => base.playFootstep(run, side, spatial));
      // 参加者が鳴らした効果音を、その位置の音として鳴らす
      hooks.on('multiplayer:event', (name, data, { spatial }) => {
        if (name !== 'audio:sfx' || typeof data?.name !== 'string') return;
        const at = Array.isArray(data.at) ? { x: data.at[0], y: data.at[1], z: data.at[2] } : null;
        base.playSfx(data.name, 0, spatial(at));
      });
      function playSfx(name, { delay = 0, at = null, share = true, spatial } = {}) {
        base.playSfx(name, delay, spatial);
        if (share && at) {
          const send = () => hooks.emit('multiplayer:send', 'audio:sfx', { name, at: [at.x, at.y, at.z] });
          if (delay > 0) setTimeout(send, delay * 1000);
          else send();
        }
      }
      if (settings)
        context.settings.addSection({
          id: 'sound',
          order: 30,
          label: context.t('metaroom.audio.settings'),
          icon: 'volume-high',
          items: () => [
            {
              type: 'range',
              label: context.t('metaroom.audio.volume'),
              min: 0,
              max: 1,
              step: 0.05,
              format: (v) => (v === 0 ? context.t('metaroom.audio.mute') : `${Math.round(v * 100)}%`),
              value: () => base.volume(),
              set: (v) => base.setVolume(Number(v)),
              // 動かし終えたときに、変更後の音量で鳴らして確かめられるようにする
              commit: () => testSound && base.playSfx(testSound)
            }
          ]
        });
      return { ...base, playSfx };
    }
  };
}
