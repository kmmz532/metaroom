// metaroom の入口。構成は docs/architecture.md、プラグインの API は docs/plugin-api.md を参照
export {
  CORE_REGISTRIES,
  createHooks,
  createKeyedRegistry,
  createPluginHost,
  createRegistries,
  createRegistry,
  loadPlugins
} from './plugins.js';
export { createMetaroom } from './app.js';
// 配信ファイルの版。キャッシュで古い metaroom.min.js を掴んでいないかの確認用
// （package.json の version と同じ値に保つ。test/bundle.test.mjs が食い違いを検出する）
export const VERSION = '0.1.0';
export { colliderFromObject } from './world/collider.js';
export { fetchJson, loadPluginConfig, mergeConfig } from './config.js';
export { createTranslator, DEFAULT_LOCALE, localeFromLanguage } from './i18n.js';
export { lang } from './lang/index.js';
export { createMovement, SPEEDS } from './player/movement.js';
export { createPlayer } from './player/player.js';
export { AVATAR_FILE_ACCEPT, createAvatarLoader } from './avatar/avatar-loader.js';
export { createDefaultAvatars } from './avatar/default-avatars.js';
export { installAvatarBar } from './avatar/avatar-bar.js';
export { createDialog } from './ui/dialog.js';
export { createFrame } from './ui/frame.js';
export { createToast } from './ui/toast.js';
export {
  buildControlsEditor,
  buildKeyBindingEditor,
  buildSettingRow,
  createSettings,
  settingText
} from './ui/settings.js';
export {
  bindableKey,
  KEY_OPTIONS,
  keyLabel,
  matchesBinding,
  resolveBindings
} from './input/key-bindings.js';
export { createKeyboardInput } from './input/keyboard.js';
export { createControls, runCommand, updateKeyHints } from './input/controls.js';
export { createJoystick, createPinchZoom } from './input/touch.js';
export {
  applyDeadzone,
  createGamepadInput,
  DEFAULT_GAMEPAD_BINDINGS,
  GAMEPAD_BUTTONS,
  readGamepad
} from './input/gamepad.js';
export { createVr, isVrSupported } from './xr/vr.js';
export { createRadialMenu, radialPages } from './ui/radial-menu.js';
export { menuItems, menuRoot, settingSections } from './ui/menu-tree.js';
export { createActionFinder, createActions } from './interaction/actions.js';
export { keyCapIcon, mouseRightIcon, renderActionPrompt } from './ui/action-prompt.js';
export { createObjects, defineRoom } from './world/objects.js';
export { WorldObject, StaticObject, Entity, EntityObject, AvatarEntity, attachSeat } from './world/world-object.js';
export { attach, createAttachment } from './world/attachment.js';
export { WorldRuntime } from './world/world-runtime.js';
export { createWorldHost, createWorldReplica } from './world/world-sharing.js';
export { createWorldSharingEndpoint, WORLD_SHARING_MESSAGES } from './world/world-sharing-endpoint.js';
export { PLATFORM_API_VERSION, checkManifest, satisfiesApiRange } from './plugin-manifest.js';
export { createAreas } from './world/areas.js';
export { createShaders } from './shaders.js';
export { createElement, wrapAngle } from './util.js';
export { VIEW } from './player/view-camera.js';

export { createSpatialQuery } from './player/spatial.js';
