// metaroom の入口。構成は docs/architecture.md、プラグインの API は docs/plugin-api.md を参照
export {
  CORE_REGISTRIES,
  createBlockers,
  createHooks,
  createKeyedRegistry,
  createPluginHost,
  createRegistries,
  createRegistry
} from './plugins.js';
export { fetchJson, loadPluginConfig, mergeConfig } from './config.js';
export { createTranslator, DEFAULT_LOCALE, localeFromLanguage } from './i18n.js';
export { lang } from './lang/index.js';
export { createMovement, SPEEDS } from './player/movement.js';
export { createDialog } from './ui/dialog.js';
