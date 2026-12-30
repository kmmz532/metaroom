// 効果音と足音のプラグイン。自分の足音（player:footstep）と参加者の足音（multiplayer:footstep）を鳴らす。
//   効果音の名前は素材の名前（'pc-build/screw' など。context.assets）とし、音声の素材は最初に読み込んでおく
//   effects: { 名前: { gain, url } }。既定の音量や、素材にない音の URL を指定する（省略可）
//   footsteps: 足音の URL の配列か、床の種類ごとの { default, grass, ... }。省略すると、素材 audio/footstep-<番号> と
//     audio/footstep-<床の種類>-<番号> を使用する
//   volumeKey: 全体の音量を保存する名前（prefs.js）
//   settings: 設定画面に「サウンド」（音量）を加えるか（既定 true）/ testSound: 音量を変えたときに鳴らす効果音の名前（既定 audio/click）
// 戻り値の API（音の入口はここに一本化。Core に playSound のような別入口は置かない）:
//   playSfx(name, { volume, shared, at, rate, pan, delay, loop, spatial }): 音を鳴らす。name は素材の名前か音声ファイルのURL。
//     volume は音量（既定 1。gain は同じ意味の旧名）。shared: true でマルチプレイの参加者にも鳴らす。
//     at（[x, y, z] か { x, y, z }）を渡すとその位置の音として聞こえ、既定で参加者にも送る（shared: false で送らない。
//     share は shared の旧名）。rate は再生速度、pan は左右（-1〜1）、delay は遅らせる秒数。
//     loop: true は繰り返し再生で自分の画面だけ（shared とは併用できない）。spatial（{ gain, pan }）は
//     自分の画面での音量と左右。戻り値の stop(fade) で止められる（fade は消えるまでの秒数。省略するとその場で止める）
//   playLoop(name, { volume, pan, rate, fade }): 繰り返し再生する（自分の画面のみ）。戻り値は { set({ gain, pan, rate }), stop(fade) }
//   playFootstep(run, side, { gain, pan, surface })・volume()・setVolume(value)
//   caption(name, { gain, pan }): 字幕に音の説明（言語ファイルの subtitle.<name>）を出す。直接鳴らした音に使う
import { createAudio } from '../../audio.js';
import { loadPref, savePref } from '../../prefs.js';
import { createSubtitles } from './subtitles.js';
import { hasTone, renderTone } from './tones.js';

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

// 参加者が送ってくる音のうち、手元にないものを取得する数の上限
const MAX_RECEIVED_SOUNDS = 64;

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
      const { dispose, ...base } = createAudio({ ...options, footsteps: steps });
      context.onDispose?.(dispose);
      const isSound = (url) => /^data:audio\/|\.(mp3|wav|ogg|m4a)([?#]|$)/i.test(url);
      // 効果音を使える状態にする。素材の音は最初にまとめて読み込む
      const isUrl = (name) =>
        /^(data:|blob:|https?:\/\/|\/|\.\/|\.\.\/)/.test(name) || /\.[a-z0-9]+([?#]|$)/i.test(name);
      const prepare = (name) => {
        if (base.hasEffect(name)) return;
        const url = effects[name]?.url ?? assets?.url?.(name) ?? (isUrl(name) ? name : undefined);
        base.addEffect(name, { url, data: !url && hasTone(name) ? renderTone(name) : undefined, gain: effects[name]?.gain ?? 1 });
      };
      const unknownSounds = new Set();
      // 登録も素材もない名前。書き間違いに気付けるよう、名前ごとに1度だけ知らせる
      function checkKnown(name) {
        prepare(name);
        if (base.hasEffect(name) || unknownSounds.has(name)) return;
        unknownSounds.add(name);
        console.warn(`[metaroom] 音 ${name} がありません。素材の名前か音声ファイルのURLを指定してください`);
      }
      // 標準の動作に付く音は、素材がなければ鳴らさない
      function playIfAvailable(name, options) {
        prepare(name);
        if (base.hasEffect(name)) playSfx(name, options);
      }
      let receivedSounds = 0;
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
        playIfAvailable(`audio/sit-${seat.floor ? 'floor' : (seat.surface ?? 'cushion')}`, { at })
      );
      // 見た目の部品を押した音（ObjectView の button）
      hooks.on('object:press', ({ sound, at }) => playIfAvailable(sound, { at }));
      // 見た目の update で鳴らした音。全員の画面で鳴るため、参加者には送らない
      // loop のある音は、同じ物の同じ音を1つだけ鳴らし続け、音量か距離で聞こえなくなれば止める
      const objectLoops = new Map(); // 物 → Map(音の名前 → playLoop の戻り値)
      hooks.on('object:sound', ({ object, sound, spatial, loop }) => {
        if (!loop) return playIfAvailable(sound, { spatial, shared: false });
        const loops = objectLoops.get(object) ?? new Map(), playing = loops.get(sound);
        const level = { gain: loop.volume * spatial.gain, pan: spatial.pan, rate: loop.rate };
        if (level.gain > 0) {
          if (playing) return playing.set(level);
          objectLoops.set(object, loops.set(sound, playLoop(sound, { ...level, fade: 0.15 })));
        } else if (playing) {
          playing.stop(0.2);
          loops.delete(sound);
          if (!loops.size) objectLoops.delete(object);
        }
      });
      hooks.on('multiplayer:footstep', (run, side, spatial, surface) => {
        base.playFootstep(run, side, { ...spatial, surface });
        caption('footstep', spatial);
      });
      // 参加者が鳴らした効果音を、その位置の音として鳴らす
      hooks.on('multiplayer:event', (name, data, { spatial } = {}) => {
        if (name !== 'audio:sfx' || typeof data?.name !== 'string') return;
        const at =
          Array.isArray(data.at) && data.at.length === 3 && data.at.every(Number.isFinite)
            ? { x: data.at[0], y: data.at[1], z: data.at[2] }
            : null;
        if (!base.hasEffect(data.name)) {
          if (receivedSounds >= MAX_RECEIVED_SOUNDS) return;
          prepare(data.name);
          if (!base.hasEffect(data.name)) return;
          receivedSounds++;
        }
        const heard = at && spatial ? spatial(at) : { gain: 1, pan: 0 };
        const sent = data.volume ?? data.gain;
        const gain = Number.isFinite(sent) ? Math.max(0, Math.min(2, sent)) : 1;
        const rate = Number.isFinite(data.rate) ? Math.max(0.25, Math.min(4, data.rate)) : 1;
        base.playSfx(data.name, 0, { ...heard, gain: heard.gain * gain, rate, maxWait: 5 });
        caption(data.name, heard);
      });
      const SFX_KEYS = new Set(['volume', 'gain', 'shared', 'share', 'at', 'rate', 'pan', 'delay', 'loop', 'spatial']);
      // volume/gain・shared/share のように同じ意味の名前が2つある場合は、食い違ったら理由を出す
      function alias(options, main, legacy) {
        if (options[main] !== undefined && options[legacy] !== undefined && options[main] !== options[legacy])
          throw new Error(`playSfx: ${main} と ${legacy} は同じ意味です。どちらか一方で指定してください`);
        return options[main] ?? options[legacy];
      }
      function positionOf(at) {
        if (at === undefined || at === null) return null;
        const values = Array.isArray(at) ? at : [at.x, at.y, at.z];
        if (values.length !== 3 || !values.every(Number.isFinite))
          throw new Error('playSfx: at は [x, y, z] か { x, y, z } の数で指定してください');
        return values;
      }
      function playSfx(name, options = {}) {
        if (typeof name !== 'string' || !name)
          throw new Error("playSfx: 音の名前かURLを指定してください（例: playSfx('audio/click')）");
        if (!options || typeof options !== 'object' || Array.isArray(options))
          throw new Error('playSfx: オプションはオブジェクトで指定してください');
        const unknown = Object.keys(options).filter((key) => !SFX_KEYS.has(key));
        if (unknown.length)
          throw new Error(`playSfx: 知らないオプション ${unknown.join('・')}（使えるのは ${[...SFX_KEYS].join('・')}）`);
        const volume = alias(options, 'volume', 'gain') ?? 1;
        const at = positionOf(options.at);
        // at がある音は従来どおり既定で参加者にも送る。at が無い音は shared: true のときだけ送る
        const shared = alias(options, 'shared', 'share') ?? Boolean(at);
        const { delay = 0, rate = 1, pan, loop = false, spatial = { gain: 1, pan: 0 } } = options;
        if (!Number.isFinite(volume) || volume < 0)
          throw new Error('playSfx: volume は 0 以上の数で指定してください');
        if (!Number.isFinite(rate) || rate <= 0) throw new Error('playSfx: rate は正の数で指定してください');
        if (pan !== undefined && !(pan >= -1 && pan <= 1))
          throw new Error('playSfx: pan は -1〜1 で指定してください');
        if (!Number.isFinite(delay) || delay < 0)
          throw new Error('playSfx: delay は 0 以上の秒数で指定してください');
        if (typeof shared !== 'boolean') throw new Error('playSfx: shared は true か false で指定してください');
        if (typeof loop !== 'boolean') throw new Error('playSfx: loop は true か false で指定してください');
        if (loop && shared) throw new Error('playSfx: loop は自分の画面だけです。shared とは併用できません');
        if (loop && delay > 0) throw new Error('playSfx: loop と delay は併用できません');
        const heard = { gain: spatial?.gain ?? 1, pan: pan ?? spatial?.pan ?? 0 };
        checkKnown(name);
        if (loop) return playLoop(name, { gain: volume * heard.gain, pan: heard.pan });
        // 初めての音は読み込み・デコードを待つ（足音のような溜め込み防止で捨てない）
        const handle = base.playSfx(name, delay, {
          gain: heard.gain * volume,
          pan: heard.pan,
          rate,
          maxWait: 5
        });
        if (delay > 0) setTimeout(() => caption(name, heard), delay * 1000);
        else caption(name, heard);
        if (shared) {
          const data = { name, gain: volume, rate, ...(at ? { at } : {}) };
          const send = () => hooks.emit('multiplayer:send', 'audio:sfx', data);
          if (delay > 0) setTimeout(send, delay * 1000);
          else send();
        }
        return handle;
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
              commit: () => testSound && playIfAvailable(testSound, { shared: false })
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
      function playLoop(name, options = {}) {
        const { volume, ...rest } = options;
        const gain = alias(options, 'volume', 'gain');
        const resolved = { ...rest, ...(gain !== undefined ? { gain } : {}) };
        checkKnown(name);
        caption(name, resolved);
        return base.playLoop(name, resolved);
      }
      return { ...base, playSfx, playLoop, caption };
    }
  };
}
