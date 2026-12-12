// ゲームコントローラーのプラグイン。ボタンは command レジストリの操作を呼ぶ。
// 移動はフィルター input:move に足し、視点はイベント look:rotate { dx, dy }（ラジアン）で知らせる。
// アプリは毎フレーム emit('frame', dt, camera) を呼び、applyFilters('input:move', { forward, right }) で移動量を得る
//
// options
//   bindings: { 操作: ボタン名 }（既定は DEFAULT_GAMEPAD_BINDINGS。ボタン名は GAMEPAD_BUTTONS のキー）
//   lookSpeed: 右スティックを倒しきったときの回転の速さ（ラジアン／秒）
//   canPress(command): 省略可。押したボタンの操作を実行してよいか
//   canMove(): 省略可。スティックで移動・視点操作をしてよいか
import { createGamepadInput, DEFAULT_GAMEPAD_BINDINGS } from '../../input/gamepad.js';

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
  canMove = () => true
} = {}) {
  return {
    id: 'gamepad',
    setup(context) {
      const input = createGamepadInput({
        bindings: { ...bindings },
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
      return { state: input.state, bindings: input.bindings, held: input.held };
    }
  };
}
