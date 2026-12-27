// コアのフック名の一覧（V2-09）。コアの名前空間（player: など）に新しいフックを足すときは、ここにも足す。
// プラグインのフック名はここに書かず、プラグインの定義の hooks で宣言する。
export const KNOWN_HOOKS = new Set([
  'action:accept',
  'action:approach-failed',
  'action:direction',
  'action:enabled',
  'action:find',
  'action:select',
  'room:enter',
  'room:leave',
  'room:visible',
  'avatar:appearance',
  'avatar:change',
  'avatar:custom',
  'avatar:customize',
  'camera:update',
  'dialog:close',
  'dialog:open',
  'escape',
  'floor:surface',
  'frame',
  'frame:hitch',
  'input:alt-click',
  'input:cancel',
  'input:command',
  'input:hover',
  'input:interact-click',
  'input:keydown',
  'input:move',
  'input:primary-end',
  'input:primary-start',
  'input:sprint',
  'keys:change',
  'look:enabled',
  'look:rotate',
  'menu:items',
  'menu:movement-key',
  'menu:open',
  'menu:relock',
  'modal:change',
  'object:material',
  'object:move',
  'object:place',
  'object:press',
  'object:remove',
  'object:sound',
  'photo:change',
  'photo:render',
  'photo:start',
  'player:before-update',
  'player:colliders',
  'player:crouch-depth',
  'player:crouch-speed',
  'player:expression-items',
  'player:footstep',
  'player:head-look',
  'player:height',
  'player:lie-down',
  'player:low-clearance',
  'player:pose-context',
  'player:posture',
  'player:remote-pose-context',
  'player:render',
  'player:seat-occupied',
  'player:seated',
  'player:stood',
  'player:seats',
  'player:sit',
  'player:speed',
  'player:speed-selection-enabled',
  'player:stand',
  'player:stand-from-prone',
  'player:supports',
  'player:swing',
  'player:swing-click',
  'player:update',
  'player:walking',
  'plugin:ready',
  'plugin:unload',
  'registry:object',
  'render:camera',
  'render:frame',
  'render:key',
  'render:rate',
  'settings:debug',
  'settings:sections',
  'top-bar:buttons',
  'settings:quality',
  'shader:source',
  'simulation:tick',
  'view:arms',
  'view:avatar',
  'view:override',
]);

// フック名の「:」より前。「:」がなければ null
export const hookNamespace = (name) => {
  const at = name.indexOf(':');
  return at > 0 ? name.slice(0, at) : null;
};
const CORE_NAMESPACES = new Set(['registry', ...[...KNOWN_HOOKS].map(hookNamespace).filter(Boolean)]);

// 名前空間がない名前も、コアのものとして扱う
export function isCoreHookNamespace(name) {
  const namespace = hookNamespace(name);
  return namespace === null || CORE_NAMESPACES.has(namespace);
}

// registry:<種類> は登録先の種類ごとに動的に作られる通知なので、種類名までは一覧に載せない
export function isKnownHook(name) {
  return KNOWN_HOOKS.has(name) || /^registry:[a-z][a-z0-9-]*$/.test(name);
}
