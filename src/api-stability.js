// 公開APIの安定性区分（V2-09）。入口（src/index.js と script版 src/bundle.js）
// から出る名前はすべてここで分類する。未分類のまま公開すると
// test/api-stability.test.mjs が落ちる。
//
// stable:       制作者が広く使う契約。同一API major内では破壊を避け、
//               変える場合は代替と移行情報を示す。
// experimental: 試作中。変更・削除があり得る。使う場合は版を固定すること。
// internal は入口に出さない（src/ 配下の直接importは非保証）。
export const API_STABILITY = Object.freeze({
  // 起動・版・プレイヤー
  createMetaroom: 'stable',
  createPlayer: 'stable',
  playerControlPlugin: 'stable',
  stairsPlugin: 'experimental', // 階段の生成（段高自動・手すり・コライダー）
  createStairs: 'experimental',
  createLStairs: 'experimental',
  createRailing: 'experimental',
  planStairs: 'experimental',
  daylightPlugin: 'experimental', // 昼夜と空
  waterPlugin: 'experimental', // 水面
  shadersPlugin: 'experimental', // 影・画面の効果（script版）
  lightweightPlugin: 'experimental', // 描画の負荷の軽減
  midiPlugin: 'experimental', // MIDI入力（許可は操作時に遅延）
  parseMidiMessage: 'experimental',
  connectMidiInput: 'experimental',
  pianoPlugin: 'experimental', // グランドピアノ（造形・旋律・MIDI/PC直接演奏・共有）
  createGrandPiano: 'experimental',
  VERSION: 'stable',
  COMMIT: 'stable',
  VERSION_INFO: 'stable',
  VERSION_LABEL: 'stable',
  API_STABILITY: 'stable',
  apiStability: 'stable',
  // プラグイン基盤
  createPluginHost: 'stable',
  loadPlugins: 'stable',
  createPluginUrlLoader: 'experimental',
  normalizePluginUrlSpec: 'experimental',
  DEFAULT_PLUGIN_IDS: 'experimental',
  createHooks: 'stable',
  createRegistry: 'stable',
  createKeyedRegistry: 'stable',
  createRegistries: 'stable',
  CORE_REGISTRIES: 'stable',
  PLATFORM_API_VERSION: 'stable',
  checkManifest: 'stable',
  satisfiesApiRange: 'stable',
  checkPluginGroup: 'stable',
  createPluginGroupManager: 'stable',
  resolvePluginGroup: 'stable',
  // 部屋・オブジェクト・当たり判定・追従
  defineRoom: 'stable',
  createObjects: 'stable',
  WorldObject: 'stable',
  EntityObject: 'stable', // 共有する物の規則・部品・見た目
  Component: 'stable',
  ObjectView: 'stable',
  attachSeat: 'stable',
  attach: 'stable',
  createAttachment: 'stable',
  colliderFromObject: 'stable',
  createCreatorApi: 'experimental', // addBox 等の制作者向け入口（app / context 経由が正）
  StaticObject: 'experimental', // 原則固定の物（BoxObject 等の土台）。階層は WorldObject > StaticObject / EntityObject > AvatarEntity で確定
  AvatarEntity: 'experimental', // 身体（プレイヤー・NPC・遠隔）。EntityObject の子
  ShapeObject: 'experimental',
  BoxObject: 'experimental',
  SphereObject: 'experimental',
  CylinderObject: 'experimental',
  FloorObject: 'experimental',
  TextObject: 'experimental',
  LightObject: 'experimental',
  ModelObject: 'experimental',
  Collider: 'experimental',
  Interactable: 'experimental',
  Seat: 'experimental',
  // 質感
  SURFACE_KINDS: 'experimental',
  surfaceColor: 'experimental',
  surfaceMaterial: 'experimental',
  surfaceMesh: 'experimental',
  detachParts: 'experimental', // モデルから扉などを切り離す
  // アバター読み込み
  createAvatarLoader: 'stable',
  AVATAR_FILE_ACCEPT: 'experimental',
  createDefaultAvatars: 'experimental',
  // スクリーン／ホログラム（script版の追加分。APIはまだ育てている）
  createScreen: 'experimental',
  portalPlugin: 'experimental',
  Door: 'experimental',
  DoorView: 'experimental',
  Keypad: 'experimental',
  KeypadView: 'experimental',
  Holdable: 'experimental',
  Carrier: 'experimental',
  Rolling: 'experimental',
  createHologram: 'experimental',
  THREE: 'experimental',
  modules: 'experimental', // script版のプラグインが共通の部品を参照する入口
  // 設定・言語
  fetchJson: 'experimental',
  loadPluginConfig: 'experimental',
  mergeConfig: 'experimental',
  createTranslator: 'experimental',
  DEFAULT_LOCALE: 'experimental',
  localeFromLanguage: 'experimental',
  lang: 'experimental',
  // 移動・入力の部品
  createMovement: 'experimental',
  SPEEDS: 'experimental',
  VIEW: 'experimental',
  createSpatialQuery: 'experimental',
  bindableKey: 'experimental',
  KEY_OPTIONS: 'experimental',
  keyLabel: 'experimental',
  matchesBinding: 'experimental',
  resolveBindings: 'experimental',
  createKeyboardInput: 'experimental',
  createControls: 'experimental',
  runCommand: 'experimental',
  updateKeyHints: 'experimental',
  createJoystick: 'experimental',
  createPinchZoom: 'experimental',
  applyDeadzone: 'experimental',
  createGamepadInput: 'experimental',
  DEFAULT_GAMEPAD_BINDINGS: 'experimental',
  GAMEPAD_BUTTONS: 'experimental',
  readGamepad: 'experimental',
  createVr: 'experimental',
  isVrSupported: 'experimental',
  // UIの部品
  createDialog: 'experimental',
  createFrame: 'experimental',
  createToast: 'experimental',
  buildControlsEditor: 'experimental',
  buildKeyBindingEditor: 'experimental',
  buildSettingRow: 'experimental',
  createSettings: 'experimental',
  settingText: 'experimental',
  createRadialMenu: 'experimental',
  radialPages: 'experimental',
  menuItems: 'experimental',
  menuRoot: 'experimental',
  settingSections: 'experimental',
  keyCapIcon: 'experimental',
  mouseRightIcon: 'experimental',
  renderActionPrompt: 'experimental',
  // 操作候補・部屋・その他
  createActionFinder: 'experimental',
  createActions: 'experimental',
  createRooms: 'experimental',
  createShaders: 'experimental',
  createElement: 'experimental',
  wrapAngle: 'experimental'
});

// 名前の安定性区分。入口に無い名前は internal（非保証）として返す。
export function apiStability(name) {
  return API_STABILITY[name] ?? 'internal';
}
