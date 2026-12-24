// オブジェクトを動かすプラグイン。options.objects の物を、ダイアログで配置し直したり持ち運んだりできるようにする。
// options は createObjectMover と同じ（object-move.js の先頭に一覧がある）。
//   keyPrefix: 共有する物の id の接頭辞（既定は object.）
// 戻り値の API は createObjectMover と同じ。holder(id) は、その物を動かしている参加者の id を返す
import { Movable } from './movable.js';
import { createObjectMover } from './object-move.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

export const lang = { ja_jp, en_us };
export { createObjectMover, Movable };

export default function objectMove({ keyPrefix = 'object.', ...options }) {
  return {
    id: 'object-move',
    lang,
    setup(context) {
      const { entities } = context;
      const movables = new Map();
      const perform = async (id, name, value) => (await entities.perform(movables.get(id), name, value)).ok;
      // 1人称では、体がカメラの向きに合わせて決まる
      const facing = () => (context.player?.firstPerson() ? context.player.view.state.yaw : null);
      const mover = createObjectMover({
        t: context.t, hooks: context.hooks, facing, ...options,
        share: {
          self: () => entities.selfId,
          holder: (id) => movables.get(id).state.heldBy,
          hold: (id) => perform(id, 'hold'),
          release: (id) => { void perform(id, 'release'); },
          put: (id, value) => perform(id, 'put', value)
        }
      });
      for (const id of options.objects.keys()) {
        const initial = mover.read(id);
        const movable = new Movable({ canPlace: (v) => mover.validate(id, v) });
        movables.set(id, movable);
        entities.place(keyPrefix + id, movable, {
          prompts: false,
          // 重なりはホストが確かめている。届く順番によっては一時的に重なるため、ここでは見ない
          onChange: () => mover.apply(id, movable.state.place ?? initial, { overlap: false })
        });
      }
      return mover;
    }
  };
}
