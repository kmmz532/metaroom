// metaroom の入口。構成は docs/architecture.md を参照
export { createPluginHost } from './plugins.js';
export { loadPluginConfig, mergeConfig } from './config.js';
export { createTranslator, localeFromLanguage } from './i18n.js';
