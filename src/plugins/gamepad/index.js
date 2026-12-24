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
// 文言は metaroom/plugins/gamepad/lang/index.js の lang をアプリが登録する（Node のテストで JSON を読まないよう分けている）
// 操作の名前は keybind レジストリの label、なければ lang の gamepad.action.<操作> を使う
import { lang } from './lang/index.js';
import { runCommand } from '../../input/controls.js';
import { createGamepadInput, DEFAULT_GAMEPAD_BINDINGS, GAMEPAD_BUTTONS } from '../../input/gamepad.js';
import { loadPref, savePref } from '../../prefs.js';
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

export default function gamepad({
  bindings = DEFAULT_GAMEPAD_BINDINGS,
  lookSpeed = 2.6,
  canPress = () => true,
  canMove = () => true,
  settings = true,
  order = 47,
  // 既定の操作（action・back・settings）と、左スティックの押し込みで走る処理を登録するか
  defaults = true
} = {}) {
  return {
    id: 'gamepad',
    lang,
    setup(context) {
      const t = context.t ?? ((key) => key);
      // 画面を開いている間は、戻る・設定のボタンだけを受け付け、スティックで動かない
      const modalOpen = () => context.ui?.modal?.isOpen() ?? false;
      if (defaults) {
        const defaultsList = {
          action: () => runCommand(context.registry('command'), 'interact'),
          back: () => {
            if (context.ui?.dialog?.isDialogOpen()) context.ui.dialog.closeDialog();
            else context.hooks.applyFilters('escape', false);
          },
          settings: () => context.settings.open()
        };
        for (const [id, run] of Object.entries(defaultsList))
          if (!context.registry('command').has(id)) context.register('command', id, run);
      }
      const allowPress = (id) => (!modalOpen() || id === 'back' || id === 'settings') && canPress(id);
      const allowMove = () => !modalOpen() && !context.menu?.state?.open && canMove();
      const saved = settings
        ? loadPref('gamepad-bindings', {}, (v) => v !== null && !Array.isArray(v), {
            share: 'gamepad-bindings',
            merge: (current, carried) => ({ ...current, ...carried })
          })
        : {};
      let releaseGamepadRendering = null;
      const input = createGamepadInput({
        bindings: loadGamepadBindings(bindings, saved),
        onPress: (id) => {
          if (allowPress(id)) {
            runCommand(context.registry('command'), id);
            context.invalidate?.();
          }
        },
        onConnect: (connected, pad) => {
          context.hooks.emit('gamepad:connect', { connected, pad });
          if (defaults) context.ui?.showToast?.(t(connected ? 'gamepad.connected' : 'gamepad.disconnected'));
          if (!connected && releaseGamepadRendering) {
            releaseGamepadRendering();
            releaseGamepadRendering = null;
          }
          context.invalidate?.();
        }
      });
      const refreshGamepads = () => {
        input.poll();
        context.invalidate?.();
      };
      window.addEventListener('gamepadconnected', refreshGamepads);
      window.addEventListener('gamepaddisconnected', refreshGamepads);
      context.onDispose(() => {
        window.removeEventListener('gamepadconnected', refreshGamepads);
        window.removeEventListener('gamepaddisconnected', refreshGamepads);
        releaseGamepadRendering?.();
        releaseGamepadRendering = null;
      });
      // Poll controllers on the independent simulation clock. A connected but
      // untouched controller must not keep the renderer's Animation Loop alive.
      context.hooks.on('simulation:tick', (dt) => {
        const { connected, move, look } = input.poll();
        const moving = connected && allowMove() &&
          (move.x !== 0 || move.y !== 0 || look.x !== 0 || look.y !== 0);
        if (moving && !releaseGamepadRendering)
          releaseGamepadRendering = context.keepRendering?.('gamepad-input') ?? null;
        else if (!moving && releaseGamepadRendering) {
          releaseGamepadRendering();
          releaseGamepadRendering = null;
        }
        if (!connected || !allowMove()) return;
        if (look.x || look.y)
          context.hooks.emit('look:rotate', { dx: look.x * lookSpeed * dt, dy: look.y * lookSpeed * dt });
      });
      context.hooks.filter('input:move', (move) => {
        if (!input.state.connected || !allowMove()) return move;
        return { forward: move.forward - input.state.move.y, right: move.right + input.state.move.x };
      });
      // 左スティックの押し込み（操作 sprint）で走る
      if (defaults)
        context.hooks.filter('input:sprint', (held) => held || (input.state.connected && input.held('sprint')));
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
