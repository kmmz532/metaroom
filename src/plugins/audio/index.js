// 効果音と足音のプラグイン。自分の足音（player:footstep）と参加者の足音（multiplayer:footstep）を鳴らす。
//   効果音の名前は素材の名前（'pc-build/screw' など。context.assets）とし、音声の素材は最初に読み込んでおく
//   effects: { 名前: { gain, url } }。既定の音量や、素材にない音の URL を指定する（省略可）
//   footsteps: 足音の URL の配列か、床の種類ごとの { default, grass, ... }。省略すると、素材 audio/footstep-<番号> と
//     audio/footstep-<床の種類>-<番号> を使用する
//   volumeKey: 全体の音量を保存する名前（prefs.js）
//   settings: 設定画面に「サウンド」（音量）を加えるか（既定 true）/ testSound: 音量を変えたときに鳴らす効果音の名前（既定 audio/click）
// 戻り値の API:
//   playSfx(name, { gain, delay, at, share, spatial }): 効果音を鳴らす。gain は既定の音量に掛ける。at（{ x, y, z }）を渡すと、マルチプレイの参加者にも
//     その位置の音として鳴らす（share: false で送らない）。spatial（{ gain, pan }）で自分の画面での音量と左右を変える
//   playLoop(name, { gain, pan, fade }): 繰り返し再生する（自分の画面のみ）。戻り値は { set({ gain, pan }), stop(fade) }
//   playFootstep(run, side, { gain, pan, surface })・volume()・setVolume(value)
//   caption(name, { gain, pan }): 字幕に音の説明（言語ファイルの subtitle.<name>）を出す。直接鳴らした音に使う
import { createAudio } from '../../audio.js';
import { loadPref, savePref } from '../../prefs.js';
import { createSubtitles } from './subtitles.js';

// 素材の足音を床の種類ごとに分ける
export function splitFootsteps(assets) {
  const steps = { default: [] };
  for (const name of assets?.names?.('audio/footstep-') ?? []) {
    const [, surface = 'default'] = /^audio\/footstep-(?:([a-z]+)-)?\d+$/.exec(name) ?? [];
    const url = assets.url(name);
    if (url) (steps[surface] ??= []).push(url);
  }
  return steps;
}

export default function audio({
  effects = {},
  footsteps,
  settings = true,
  testSound = 'audio/click',
  ...options
} = {}) {
  return {
    id: 'audio',
    setup(context) {
      const { hooks, assets } = context;
      const steps = footsteps ?? splitFootsteps(assets);
      const base = createAudio({ ...options, footsteps: steps });
      const isSound = (url) => /^data:audio\/|\.(mp3|wav|ogg|m4a)([?#]|$)/i.test(url);
      // 効果音を使える状態にする。素材の音は最初にまとめて読み込む
      const prepare = (name) =>
        base.addEffect(name, { url: effects[name]?.url ?? assets?.url?.(name), gain: effects[name]?.gain ?? 1 });
      for (const name of Object.keys(effects)) prepare(name);
      for (const name of assets?.names?.() ?? []) if (isSound(assets.url(name))) prepare(name);
      // 字幕。言語ファイルに subtitle.<音の名前> がある音だけを表示する
      let showSubtitles = loadPref('subtitles', false, undefined, { share: 'subtitles' });
      let subtitles = null;
      function caption(name, spatial) {
        if (!showSubtitles || (spatial && spatial.gain <= 0)) return;
        const key = `subtitle.${name}`;
        const text = context.t(key);
        if (!text || text === key) return;
        subtitles ??= createSubtitles();
        subtitles.show(text, spatial?.pan ?? 0);
      }
      context.onDispose?.(() => subtitles?.dispose());
      hooks.on('player:footstep', (run, side, surface) => base.playFootstep(run, side, { surface }));
      // 腰を下ろした音。座面の素材（seat.surface）がなければクッションとする
      hooks.on('player:seated', (seat, at) =>
        playSfx(`audio/sit-${seat.floor ? 'floor' : (seat.surface ?? 'cushion')}`, { at })
      );
      hooks.on('multiplayer:footstep', (run, side, spatial, surface) => {
        base.playFootstep(run, side, { ...spatial, surface });
        caption('footstep', spatial);
      });
      // 参加者が鳴らした効果音を、その位置の音として鳴らす
      hooks.on('multiplayer:event', (name, data, { spatial }) => {
        if (name !== 'audio:sfx' || typeof data?.name !== 'string') return;
        const at = Array.isArray(data.at) ? { x: data.at[0], y: data.at[1], z: data.at[2] } : null;
        prepare(data.name);
        const heard = spatial(at);
        const gain = Number.isFinite(data.gain) ? Math.max(0, Math.min(2, data.gain)) : 1;
        base.playSfx(data.name, 0, { ...heard, gain: heard.gain * gain });
        caption(data.name, heard);
      });
      function playSfx(name, { gain = 1, delay = 0, at = null, share = true, spatial = { gain: 1, pan: 0 } } = {}) {
        prepare(name);
        base.playSfx(name, delay, { ...spatial, gain: spatial.gain * gain });
        if (delay > 0) setTimeout(() => caption(name, spatial), delay * 1000);
        else caption(name, spatial);
        if (!share || !at) return;
        const send = () => hooks.emit('multiplayer:send', 'audio:sfx', { name, gain, at: [at.x, at.y, at.z] });
        if (delay > 0) setTimeout(send, delay * 1000);
        else send();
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
              commit: () => testSound && playSfx(testSound, { share: false })
            },
            {
              type: 'toggle',
              label: context.t('metaroom.audio.subtitles'),
              value: () => showSubtitles,
              set(value) {
                showSubtitles = value;
                savePref('subtitles', value);
              }
            }
          ]
        });
      function playLoop(name, options) {
        prepare(name);
        caption(name, options);
        return base.playLoop(name, options);
      }
      return { ...base, playSfx, playLoop, caption };
    }
  };
}
