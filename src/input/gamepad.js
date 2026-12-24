// ゲームコントローラー（Gamepad API の standard 配置）の入力。
// 毎フレーム poll() を呼ぶと、スティックの値と、押されたボタンに割り当てた操作を返す。
export const GAMEPAD_BUTTONS = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  lb: 4,
  rb: 5,
  lt: 6,
  rt: 7,
  back: 8,
  start: 9,
  ls: 10,
  rs: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15
};

// 操作 → ボタン名の初期割り当て
export const DEFAULT_GAMEPAD_BINDINGS = {
  jump: 'a',
  action: 'x',
  interactNext: 'rb',
  back: 'b',
  menu: 'y',
  sprint: 'ls',
  crouch: 'rs',
  settings: 'start'
};

// 遊びを除いて 0〜1 に伸ばす
export function applyDeadzone(x, y, deadzone = 0.15) {
  const length = Math.hypot(x, y);
  if (length <= deadzone) return { x: 0, y: 0 };
  const scale = Math.min(1, (length - deadzone) / (1 - deadzone)) / length;
  return { x: x * scale, y: y * scale };
}

const pressed = (button) => Boolean(button && (button.pressed || button.value > 0.5));

export function readGamepad(pad, { bindings = DEFAULT_GAMEPAD_BINDINGS, deadzone = 0.15 } = {}) {
  const axis = (i) => pad?.axes?.[i] ?? 0;
  const buttons = {};
  for (const [action, name] of Object.entries(bindings))
    buttons[action] = pressed(pad?.buttons?.[GAMEPAD_BUTTONS[name]]);
  // 十字キーも移動に使う
  const dpad = (i) => (pressed(pad?.buttons?.[i]) ? 1 : 0);
  const move = applyDeadzone(axis(0), axis(1), deadzone);
  move.x += dpad(15) - dpad(14);
  move.y += dpad(13) - dpad(12);
  return { move, look: applyDeadzone(axis(2), axis(3), deadzone), buttons };
}

// getGamepads: navigator.getGamepads の代わり（テスト用）
// onPress(action) は押した瞬間に1回だけ呼ぶ
export function createGamepadInput({
  bindings = { ...DEFAULT_GAMEPAD_BINDINGS },
  deadzone = 0.15,
  onPress = () => {},
  onConnect = () => {},
  getGamepads = () => globalThis.navigator?.getGamepads?.() ?? []
} = {}) {
  let previous = {};
  const state = { connected: false, move: { x: 0, y: 0 }, look: { x: 0, y: 0 }, buttons: {} };
  function poll() {
    const pad = [...getGamepads()].find((p) => p?.connected);
    if (Boolean(pad) !== state.connected) {
      state.connected = Boolean(pad);
      onConnect(state.connected, pad);
    }
    if (!pad) {
      state.move = { x: 0, y: 0 };
      state.look = { x: 0, y: 0 };
      state.buttons = {};
      // 押したまま切断しても、つなぎ直した後の押下を受け付ける
      previous = {};
      return state;
    }
    Object.assign(state, readGamepad(pad, { bindings, deadzone }));
    for (const [action, down] of Object.entries(state.buttons)) {
      if (down && !previous[action]) onPress(action);
      previous[action] = down;
    }
    return state;
  }
  return { state, bindings, poll, held: (action) => Boolean(state.buttons[action]) };
}
