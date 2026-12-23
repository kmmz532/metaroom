// オブジェクトを動かすプラグイン。options.objects の物を、ダイアログで配置し直したり持ち運んだりできるようにする。
// options は createObjectMover と同じ（object-move.js の先頭に一覧がある）。
// 物の位置は参加者と共有する（キーは keyPrefix＋物の id）
import { createObjectMover } from './object-move.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

export const lang = { ja_jp, en_us };
export { createObjectMover };

const sameList = (a, b) =>
  Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

export default function objectMove(options) {
  return {
    id: 'object-move',
    setup(context) {
      // 1人称では、体がカメラの向きに合わせて決まる
      const facing = () => (context.player?.firstPerson() ? context.player.view.state.yaw : null);
      const mover = createObjectMover({ t: context.t, hooks: context.hooks, facing, ...options });
      const prefix = options.keyPrefix ?? 'object.';
      for (const id of options.objects.keys())
        context.shared.value(prefix + id, {
          get: () => mover.read(id),
          // 重なりは、書き換えを受け付けるとき（ホストの validate）にだけ確かめる
          onChange: (v) => mover.apply(id, v, { overlap: false }),
          validate: (v) => mover.validate(id, v),
          accept: (v) => mover.validate(id, v, { overlap: false }),
          equal: sameList,
          // 動かしている参加者（ロックを持つ参加者）だけが書き換えられる
          lock: true
        });
      return mover;
    }
  };
}
