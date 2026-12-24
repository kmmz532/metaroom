// エモートのカスタマイズ。アクションメニューの「エモート」に、登録したプリセットと、編集する画面を開く項目を加える。
// 動きは再生するときに参加者へ送り、相手の画面でも同じ動きになる（相手もこのプラグインを使用しているとき）
//
// options
//   player: createPlayer の戻り値
//   storageKey: プリセットを保存する名前（prefs.js。既定 emote-custom）
import { createPresetStore } from '../../ui/presets.js';
import { openEmoteDialog } from './dialog.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };
import { decodeMotion, emptyMotion, motionDefinition } from './motion.js';
import './style.css';

export const lang = { ja_jp, en_us };

const ACTION_ID = 'custom-emote';
const CACHE_SIZE = 32;

export default function emoteCustomize({ player, storageKey = 'emote-custom' }) {
  return {
    id: 'emote-customize',
    lang,
    setup(context) {
      const { t, hooks, ui: { dialog, showToast } } = context;
      const store = createPresetStore({
        storageKey,
        share: 'emote-presets',
        valid: (value) => decodeMotion(value) !== null
      });

      // 参加者の動作の定義は毎フレーム求められるため、作ったものを使い回す。
      // 定義は姿勢の値を使い回すが、求めた直後に反映するため、複数のアバターで共有できる
      const definitions = new Map();
      function definitionOf(text) {
        if (!definitions.has(text)) {
          const motion = decodeMotion(text);
          if (definitions.size >= CACHE_SIZE) definitions.delete(definitions.keys().next().value);
          definitions.set(text, motion && motionDefinition(motion));
        }
        return definitions.get(text);
      }
      context.register('avatar-action', ACTION_ID, ({ motion }) => (motion ? definitionOf(motion) : null));
      const play = (motion) => player.playEmote(ACTION_ID, definitionOf(motion), { motion });

      const draft = { motion: emptyMotion(), frame: 0, joint: 'rightUpperArm', free: false, id: null, name: '' };
      const rotate = (dx, dy) => hooks.emit('look:rotate', { dx, dy });
      const open = () =>
        openEmoteDialog({
          dialog,
          t,
          hooks,
          canvas: context.render.renderer.domElement,
          player,
          rotate,
          draft,
          store,
          showToast
        });
      context.menu.add('emotes', () => [
        ...store.list().map(({ name, value: motion }) => ({
          label: name,
          icon: 'child-reaching',
          order: 60,
          active: player.emote.id === ACTION_ID && player.emote.params?.motion === motion,
          run: () => play(motion)
        })),
        {
          label: t('emoteCustomize.menu'),
          icon: 'sliders',
          order: 100,
          // 伏せている間は、エモートの姿勢を反映しない
          visible: () => player.movement.state.proneBlend === 0,
          dialog: true,
          run: open
        }
      ]);
      // 登録したプリセットの一覧。VRChat 向けの書き出しが使う。1周期を取り出せるように、2回以上繰り返す定義にする
      const presets = () => store.list().map(({ name, value }) => {
        const motion = decodeMotion(value);
        const period = motion.step * motion.frames.length;
        return { label: name, def: { ...motionDefinition({ ...motion, repeat: Math.max(2, motion.repeat) }), period } };
      });
      return { open, presets };
    }
  };
}
