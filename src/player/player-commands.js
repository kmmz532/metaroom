// プレイヤーの操作（登録先 command）
import { VIEW } from './view-camera.js';

// 全画面にして、Ctrl+W などのキーも部屋の操作に使えるようキーボードを確保する
export function createFullscreenToggle({ keyboard, keyboardLock, showToast, t }) {
  return async () => {
    const codes = Object.keys(keyboard.arrowKeys).flatMap(keyboard.movementKeys);
    const modifiers = ['Control', 'Shift', 'Alt'];
    const result = await keyboardLock.toggle(['KeyW', ...codes.filter((code) => !modifiers.includes(code))]);
    if (['locked', 'unsupported', 'failed'].includes(result)) showToast(t(`metaroom.player.fullscreen.${result}`));
  };
}

// 登録し、取り消す関数の配列を返す。overrides は、同じ ID の操作を差し替える（null で登録しない）
export function registerPlayerCommands({ host, movement, sitting, view, photo, toggleBrowOverlay, toggleFullscreen, overrides }) {
  const commands = {
    jump: () => movement.startJump(),
    sit: () => sitting.toggle(),
    prone: () => movement.toggleProne(),
    cycleView: () => view.cycle(),
    firstView: () => view.setMode(VIEW.FIRST),
    secondView: () => view.setMode(VIEW.SECOND),
    thirdView: () => view.setMode(VIEW.THIRD),
    photo: () => photo.toggle(),
    brow: toggleBrowOverlay,
    crouch: () => movement.toggleDeepCrouch(),
    fullscreen: () => toggleFullscreen(),
    ...overrides
  };
  const registered = host.registries.of('command');
  return Object.entries(commands)
    .filter(([id, run]) => run && !registered.has(id))
    .map(([id, run]) => host.registries.register('command', id, run));
}
