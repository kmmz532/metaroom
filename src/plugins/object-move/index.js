// オブジェクトを動かすプラグイン。options.objects の物を、ダイアログで配置し直したり持ち運んだりできるようにする。
// options は createObjectMover と同じ（object-move.js の先頭に一覧がある）。
// 物の位置は参加者と共有する（キーは keyPrefix＋物の id）
import { createObjectMover } from './object-move.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };
export { createObjectMover };

const sameList = (a, b) =>
  Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

export default function objectMove(options) {
  return {
    id: 'object-move',
    setup(context) {
      const mover = createObjectMover({ t: context.t, hooks: context.hooks, ...options });
      const prefix = options.keyPrefix ?? 'object.';
      for (const id of options.objects.keys())
        context.shared.define(prefix + id, {
          read: () => mover.read(id),
          apply: (v) => mover.apply(id, v),
          validate: (v) => mover.validate(id, v),
          equal: sameList,
          // 動かしている参加者（ロックを持つ参加者）だけが書き換えられる
          lock: true
        });
      return mover;
    }
  };
}
