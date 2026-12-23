// 絵を描くプラグイン。options は createPaint と同じ（paint.js の先頭に一覧がある）。
// 複数の物に使う場合は、options.id でプラグインの id を変える。
// options.sharedKey を指定すると、描いた絵を参加者と共有する（PNG の data URL、maxBytes まで）
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };
import { createPaint } from './paint.js';

export const lang = { ja_jp, en_us };
export { createPaint };

export const isPngDataUrl = (value, maxBytes = 524288) =>
  typeof value === 'string' && value.length <= maxBytes && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);

export default function paint({ id = 'paint', sharedKey, maxBytes, ...options }) {
  return {
    id,
    setup(context) {
      const api = createPaint({ t: context.t, ...options });
      if (sharedKey)
        context.shared.value(sharedKey, {
          get: api.read,
          validate: (value) => isPngDataUrl(value, maxBytes),
          onChange: (value, source) => { if (source === 'remote') api.apply(value); }
        });
      return api;
    }
  };
}
