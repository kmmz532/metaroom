// metaroom の入口。構成は docs/architecture.md、プラグインの API は docs/plugin-api.md を参照
export {
  CORE_REGISTRIES,
  createHooks,
  createKeyedRegistry,
  createPluginHost,
  createRegistries,
  createPluginUrlLoader,
  createRegistry,
  loadPlugins,
  normalizePluginUrlSpec
} from './plugins.js';
export { createMetaroom } from './app.js';
export { COMMIT, VERSION, VERSION_INFO, VERSION_LABEL } from './version.js';
export { API_STABILITY, apiStability } from './api-stability.js';
export { colliderFromObject } from './world/collider.js';
export {
  BoxObject,
  Collider,
  CylinderObject,
  FloorObject,
  Interactable,
  LightObject,
  ModelObject,
  Seat,
  ShapeObject,
  SphereObject,
  StaticObject,
  TextObject,
  createCreatorApi
} from './creator-api.js';
export { detachParts } from './world/model.js';
export { SURFACE_KINDS, surfaceColor, surfaceMaterial, surfaceMesh } from './surfaces.js';
export { AvatarEntity } from './player/avatar-entity.js';
export { fetchJson, loadPluginConfig, mergeConfig } from './config.js';
export { createTranslator, DEFAULT_LOCALE, localeFromLanguage } from './i18n.js';
export { lang } from './lang/index.js';
export { createMovement, SPEEDS } from './player/movement.js';
export { createPlayer } from './player/player.js';
export { default as playerControlPlugin } from './plugins/player-control/index.js';
export { default as stairsPlugin, createStairs, createLStairs, createRailing, planStairs } from './plugins/stairs/index.js';
export { default as daylightPlugin } from './plugins/daylight/index.js';
export { default as lightweightPlugin } from './plugins/lightweight/index.js';
export { default as waterPlugin } from './plugins/water/index.js';
export { default as midiPlugin, parseMidiMessage, connectMidiInput } from './plugins/midi/index.js';
export { default as pianoPlugin, createGrandPiano } from './plugins/piano/index.js';
export { AVATAR_FILE_ACCEPT, createAvatarLoader } from './avatar/avatar-loader.js';
export { createDefaultAvatars } from './avatar/default-avatars.js';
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
export { WorldObject, attachSeat } from './world/world-object.js';
export { Component, EntityObject } from './world/entity/entity-object.js';
export { ObjectView } from './world/entity/object-view.js';
export { attach, createAttachment } from './world/attachment.js';
export { PLATFORM_API_VERSION, checkManifest, satisfiesApiRange } from './plugin-manifest.js';
export { checkPluginGroup, createPluginGroupManager, resolvePluginGroup } from './plugin-group.js';
export { createRooms } from './world/areas.js';
export { createShaders } from './shaders.js';
export { createElement, wrapAngle } from './util.js';
export { VIEW } from './player/view-camera.js';

export { createSpatialQuery } from './player/spatial.js';
