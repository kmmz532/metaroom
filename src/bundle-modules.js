// script版（metaroom.min.js・metaroom-core.min.js）で、プラグインが共通の部品を参照する入口。
// キーは npm 版の import と同じ名前とし、本体と同じ実体を返す。
//   const { wrapAngle } = Metaroom.modules['metaroom/util.js'];
// 部品を別に読み込むと、表情などの状態が本体と分かれるため、必ずここから参照する。
import * as THREE from 'three';
import * as avatarConvert from '@metaroom/avatar/avatar-convert.js';
import * as avatarExpressionState from '@metaroom/avatar/avatar-expression-state.js';
import * as avatarFiles from '@metaroom/avatar/avatar-files.js';
import * as avatarRemote from '@metaroom/avatar/avatar-remote.js';
import * as avatarTextures from '@metaroom/avatar/avatar-textures.js';
import * as metaroom from './index.js';
import * as appearanceModel from './avatar/appearance-model.js';
import * as avatarController from './avatar/avatar-controller.js';
import * as avatarSession from './avatar/avatar-session.js';
import * as defaultAvatars from './avatar/default-avatars.js';
import * as handItem from './avatar/hand-item.js';
import * as overheadAnchor from './avatar/overhead-anchor.js';
import * as pose from './avatar/pose.js';
import * as scaredBrows from './avatar/scared-brows.js';
import * as scaredMouth from './avatar/scared-mouth.js';
import * as canvasTexture from './canvas-texture.js';
import * as keyBindings from './input/key-bindings.js';
import * as liveBatch from './live-batch.js';
import * as meshRay from './mesh-ray.js';
import * as stateCodec from './multiplayer/state-codec.js';
import * as offscreenImage from './offscreen-image.js';
import * as collision from './physics/collision.js';
import * as avatarEntity from './player/avatar-entity.js';
import * as character from './player/character.js';
import * as characterAvatar from './player/character-avatar.js';
import * as movement from './player/movement.js';
import * as sitting from './player/sitting.js';
import * as viewCamera from './player/view-camera.js';
import * as avatarLoader from './avatar/avatar-loader.js';
import * as stairs from './plugins/stairs/index.js';
import * as prefs from './prefs.js';
import * as proceduralTexture from './procedural-texture.js';
import * as reducedMotion from './reduced-motion.js';
import * as shapes from './shapes.js';
import * as surfaces from './surfaces.js';
import * as staticBatch from './static-batch.js';
import * as sideDialog from './ui/side-dialog.js';
import * as surfaceView from './ui/surface-view.js';
import * as util from './util.js';
import * as entityObject from './world/entity/entity-object.js';
import * as shapeProbe from './world/shape-probe.js';

export const coreModules = Object.freeze({
  three: THREE,
  metaroom,
  '@metaroom/avatar/avatar-convert.js': avatarConvert,
  '@metaroom/avatar/avatar-expression-state.js': avatarExpressionState,
  '@metaroom/avatar/avatar-files.js': avatarFiles,
  '@metaroom/avatar/avatar-remote.js': avatarRemote,
  '@metaroom/avatar/avatar-textures.js': avatarTextures,
  'metaroom/avatar/appearance-model.js': appearanceModel,
  'metaroom/avatar/avatar-controller.js': avatarController,
  'metaroom/avatar/avatar-session.js': avatarSession,
  'metaroom/avatar/default-avatars.js': defaultAvatars,
  'metaroom/avatar/hand-item.js': handItem,
  'metaroom/avatar/overhead-anchor.js': overheadAnchor,
  'metaroom/avatar/pose.js': pose,
  'metaroom/avatar/scared-brows.js': scaredBrows,
  'metaroom/avatar/scared-mouth.js': scaredMouth,
  'metaroom/canvas-texture.js': canvasTexture,
  'metaroom/input/key-bindings.js': keyBindings,
  'metaroom/live-batch.js': liveBatch,
  'metaroom/mesh-ray.js': meshRay,
  'metaroom/multiplayer/state-codec.js': stateCodec,
  'metaroom/offscreen-image.js': offscreenImage,
  'metaroom/physics/collision.js': collision,
  'metaroom/player/avatar-entity.js': avatarEntity,
  'metaroom/player/character.js': character,
  'metaroom/player/character-avatar.js': characterAvatar,
  'metaroom/player/movement.js': movement,
  'metaroom/player/sitting.js': sitting,
  'metaroom/player/view-camera.js': viewCamera,
  'metaroom/avatar/avatar-loader.js': avatarLoader,
  'metaroom/plugins/stairs': stairs,
  'metaroom/prefs.js': prefs,
  'metaroom/procedural-texture.js': proceduralTexture,
  'metaroom/reduced-motion.js': reducedMotion,
  'metaroom/shapes.js': shapes,
  'metaroom/surfaces.js': surfaces,
  'metaroom/static-batch.js': staticBatch,
  'metaroom/ui/side-dialog.js': sideDialog,
  'metaroom/ui/surface-view.js': surfaceView,
  'metaroom/util.js': util,
  'metaroom/world/entity/entity-object.js': entityObject,
  'metaroom/world/shape-probe.js': shapeProbe
});
