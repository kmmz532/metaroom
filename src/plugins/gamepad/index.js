// ゲームコントローラーのプラグイン。ボタンは command レジストリの操作を呼ぶ。
// 移動はフィルター input:move に足し、視点はイベント look:rotate { dx, dy }（ラジアン）で知らせる。
// アプリは毎フレーム emit('frame', dt, camera) を呼び、applyFilters('input:move', { forward, right }) で移動量を得る
//
// options
//   bindings: { 操作: ボタン名 }（既定は DEFAULT_GAMEPAD_BINDINGS。ボタン名は GAMEPAD_BUTTONS のキー）
//   lookSpeed: 右スティックを倒しきったときの回転の速さ（ラジアン／秒）
//   canPress(command): 省略可。押したボタンの操作を実行してよいか
//   canMove(): 省略可。スティックで移動・視点操作をしてよいか
//   settings: 設定画面に「コントローラー」の節を追加するか（既定 true）。割り当ては gamepad-bindings に保存する
//   order: その節の並び順
// 操作の名前は keybind レジストリの label、なければ lang の gamepad.action.<操作> を使う
import { createGamepadInput, DEFAULT_GAMEPAD_BINDINGS, GAMEPAD_BUTTONS } from '../../input/gamepad.js';
import { loadPref, savePref } from '../../prefs.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };
const BUTTON_LABELS = {
  a: 'A',
  b: 'B',
  x: 'X',
  y: 'Y',
  lb: 'LB',
  rb: 'RB',
  lt: 'LT',
  rt: 'RT',
  back: 'Back',
  start: 'Start',
  ls: 'L3',
  rs: 'R3',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→'
};

// 保存した割り当てのうち、使えるボタン名だけを残す
export function loadGamepadBindings(defaults, saved = {}) {
  const result = { ...defaults };
  for (const [id, name] of Object.entries(saved ?? {}))
    if (id in defaults && name in GAMEPAD_BUTTONS) result[id] = name;
  return result;
}

// command レジストリの操作を ID で実行する
export const runCommand = (context, id) => {
  const command = context.registry('command').get(id);
  if (typeof command === 'function') command();
  else command?.run?.();
  return Boolean(command);
};

export default function gamepad({
  bindings = DEFAULT_GAMEPAD_BINDINGS,
  lookSpeed = 2.6,
  canPress = () => true,
  canMove = () => true,
  settings = true,
  order = 47
} = {}) {
  return {
    id: 'gamepad',
    setup(context) {
      const t = context.t ?? ((key) => key);
      const saved = settings ? loadPref('gamepad-bindings', {}, (v) => v !== null && !Array.isArray(v)) : {};
      const input = createGamepadInput({
        bindings: loadGamepadBindings(bindings, saved),
        onPress: (id) => {
          if (canPress(id)) runCommand(context, id);
        },
        onConnect: (connected, pad) => context.emit('gamepad:connect', { connected, pad })
      });
      context.on('frame', (dt) => {
        const { look, connected } = input.poll();
        if (!connected || !canMove()) return;
        if (look.x || look.y) context.emit('look:rotate', { dx: look.x * lookSpeed * dt, dy: look.y * lookSpeed * dt });
      });
      context.hooks.filter('input:move', (move) => {
        if (!input.state.connected || !canMove()) return move;
        return { forward: move.forward - input.state.move.y, right: move.right + input.state.move.x };
      });
      // 同じボタンを使っていた操作とは入れ替える
      function setBinding(id, name) {
        const other = Object.keys(input.bindings).find((key) => key !== id && input.bindings[key] === name);
        if (other) input.bindings[other] = input.bindings[id];
        input.bindings[id] = name;
        savePref('gamepad-bindings', input.bindings);
        return other;
      }
      function resetBindings() {
        Object.assign(input.bindings, bindings);
        savePref('gamepad-bindings', input.bindings);
      }
      const label = (id) => {
        const keybind = context.registry('keybind').get(id);
        return keybind?.label ?? t(`gamepad.action.${id}`);
      };
      if (settings)
        context.settings.addSection({
          id: 'gamepad',
          order,
          label: t('gamepad.settings'),
          icon: 'gamepad',
          items: () => [
            ...Object.keys(input.bindings).map((id) => ({
              type: 'select',
              label: label(id),
              options: BUTTON_LABELS,
              value: () => input.bindings[id],
              set: (name) => setBinding(id, name)
            })),
            { type: 'button', label: t('gamepad.reset'), button: t('gamepad.resetButton'), run: resetBindings }
          ]
        });
      return { state: input.state, bindings: input.bindings, held: input.held, setBinding, resetBindings };
    }
  };
}
