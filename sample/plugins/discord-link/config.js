import { loadPref, savePref } from 'metaroom/prefs.js';
import { normalizeDiscordWebhookUrl } from './webhook.js';

const PREF_NAME = 'discord-link:v1';
const NOTIFICATION_KEYS = ['chat', 'lifecycle', 'join', 'leave'];

function defaults() {
  return {
    webhookUrl: null,
    enabled: false,
    notifications: { chat: true, lifecycle: true, join: true, leave: true }
  };
}

function isStoredConfig(value) {
  return Boolean(
    value &&
    typeof value === 'object' &&
    (value.webhookUrl === null || normalizeDiscordWebhookUrl(value.webhookUrl)) &&
    typeof value.enabled === 'boolean' &&
    value.notifications &&
    NOTIFICATION_KEYS.every((key) => typeof value.notifications[key] === 'boolean')
  );
}

function copyConfig(value) {
  return {
    webhookUrl: value.webhookUrl,
    enabled: value.enabled,
    notifications: { ...value.notifications }
  };
}

export function createDiscordConfig() {
  const stored = loadPref(PREF_NAME, null, isStoredConfig);
  let value = stored ? copyConfig(stored) : defaults();
  let persistence = stored ? 'permanent' : 'temporary';

  const saveIfPermanent = () => {
    if (persistence === 'permanent') savePref(PREF_NAME, copyConfig(value));
  };

  return {
    get: () => copyConfig(value),
    persistence: () => persistence,
    setWebhookUrl(url) {
      const normalized = normalizeDiscordWebhookUrl(url);
      if (!normalized) throw new TypeError('Invalid Discord webhook URL');
      value.webhookUrl = normalized;
      value.enabled = true;
      saveIfPermanent();
    },
    setEnabled(enabled) {
      value.enabled = Boolean(enabled);
      saveIfPermanent();
    },
    setNotification(key, enabled) {
      if (!NOTIFICATION_KEYS.includes(key)) throw new RangeError(`Unknown notification: ${key}`);
      value.notifications[key] = Boolean(enabled);
      saveIfPermanent();
    },
    setPersistence(mode) {
      if (mode !== 'temporary' && mode !== 'permanent') throw new RangeError('Invalid persistence mode');
      persistence = mode;
      if (mode === 'permanent') savePref(PREF_NAME, copyConfig(value));
      else savePref(PREF_NAME, null);
    },
    remove() {
      value = defaults();
      persistence = 'temporary';
      savePref(PREF_NAME, null);
    }
  };
}
