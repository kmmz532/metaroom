import { matchesBinding } from './key-bindings.js';

const ARROW_KEYS = { forward: 'ArrowUp', backward: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };

// 押下中のキーと、移動キーの二度押しによる走行を管理する。
// bindings は createKeyBindings の bindings（操作名 → キーコード）を渡す。
export function createKeyboardInput({
  bindings,
  target = window,
  doubleTapMs = 300,
  canPress = () => true,
  sprintTapActions = () => Object.keys(ARROW_KEYS),
  preventDefault = () => false
}) {
  const keys = {};
  const lastTap = {};
  const state = { sprintHeld: false };
  const movementKeys = (action) => [bindings[action], ARROW_KEYS[action]];
  const matchesMovement = (code, actions) =>
    actions.some((action) => movementKeys(action).some((key) => matchesBinding(code, key)));
  const isMovementKey = (code) => matchesMovement(code, Object.keys(ARROW_KEYS));
  const isSprintTapKey = (code) => matchesMovement(code, sprintTapActions());
  const isTyping = (e) =>
    /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? '') || Boolean(e.target?.isContentEditable);

  function bindingHeld(action) {
    const binding = bindings[action];
    return Boolean(keys[binding] || keys[binding + 'Left'] || keys[binding + 'Right']);
  }
  function releaseKeys() {
    for (const code in keys) keys[code] = false;
    state.sprintHeld = false;
  }
  function onKeyDown(e) {
    if (!canPress(e) || isTyping(e)) return;
    if (isMovementKey(e.code) || e.code === 'Space' || preventDefault(e)) e.preventDefault();
    keys[e.code] = true;
    if (isSprintTapKey(e.code) && !e.repeat) {
      if (e.timeStamp - (lastTap[e.code] ?? -1e9) < doubleTapMs) state.sprintHeld = true;
      lastTap[e.code] = e.timeStamp;
    }
  }
  function onKeyUp(e) {
    keys[e.code] = false;
    if (!Object.keys(keys).some((code) => keys[code] && isSprintTapKey(code))) state.sprintHeld = false;
  }
  target.addEventListener('keydown', onKeyDown);
  target.addEventListener('keyup', onKeyUp);
  target.addEventListener('blur', releaseKeys);

  return {
    keys,
    state,
    arrowKeys: ARROW_KEYS,
    movementKeys,
    isMovementKey,
    isTyping,
    bindingHeld,
    movementKeyHeld: (action) => bindingHeld(action) || Boolean(keys[ARROW_KEYS[action]]),
    releaseKeys,
    dispose() {
      target.removeEventListener('keydown', onKeyDown);
      target.removeEventListener('keyup', onKeyUp);
      target.removeEventListener('blur', releaseKeys);
    }
  };
}

// アクション名 → 処理の表を、押されたキーに応じて実行する。
export function dispatchKeyAction(e, bindings, actions, allow = () => true) {
  const action = Object.keys(actions).find((name) => matchesBinding(e.code, bindings[name]));
  if (!action || !allow(action)) return null;
  e.preventDefault();
  actions[action]();
  return action;
}
