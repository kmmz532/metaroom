// エモートのプラグイン。config.json の enabled に挙げたエモートを、表示名（lang/）付きで返す。
// 再生と姿勢への反映はコアの姿勢の処理が行う
import { mergeConfig } from '../../config.js';
import defaults from './config.json' with { type: 'json' };
import { EMOTE_DEFINITIONS } from './emotes.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

export const lang = { ja_jp, en_us };
export { defaults, EMOTE_DEFINITIONS };

// { id: { label, icon, duration, aim, ... } } を返す
export function createEmotes({ config = {}, t = (key) => key } = {}) {
  const { enabled } = mergeConfig(defaults, config);
  const emotes = {};
  for (const id of enabled) {
    if (!Object.hasOwn(EMOTE_DEFINITIONS, id)) continue;
    emotes[id] = { ...EMOTE_DEFINITIONS[id], label: t(`emotes.${id}`) };
  }
  return emotes;
}

// エモートを context.register('emote', id, 定義) で登録する
export default function emotes(options = {}) {
  return {
    id: 'emotes',
    lang,
    setup(context) {
      const list = createEmotes({ t: context.t, ...options });
      for (const [id, def] of Object.entries(list)) context.register('emote', id, def);
      return { emotes: list };
    }
  };
}
