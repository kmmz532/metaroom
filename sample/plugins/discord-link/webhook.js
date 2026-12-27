const WEBHOOK_HOSTS = new Set(['discord.com', 'discordapp.com']);
const MAX_CONTENT_LENGTH = 2000;

export function normalizeDiscordWebhookUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (
      url.protocol !== 'https:' ||
      !WEBHOOK_HOSTS.has(url.hostname.toLowerCase()) ||
      url.port ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+\/?$/.test(url.pathname)
    ) return null;
    url.pathname = url.pathname.replace(/\/$/, '');
    return url.toString();
  } catch {
    return null;
  }
}

export function isDiscordWebhookUrl(value) {
  return normalizeDiscordWebhookUrl(value) !== null;
}

export function createWebhookPayload(content) {
  const text = String(content ?? '').slice(0, MAX_CONTENT_LENGTH);
  if (!text.trim()) throw new TypeError('Discord webhook message must not be empty');
  return {
    content: text,
    allowed_mentions: { parse: [] }
  };
}

export async function postDiscordWebhook(url, content, {
  fetchImpl = globalThis.fetch,
  FormDataImpl = globalThis.FormData,
  keepalive = false
} = {}) {
  const normalized = normalizeDiscordWebhookUrl(url);
  if (!normalized) throw new TypeError('Invalid Discord webhook URL');
  if (typeof fetchImpl !== 'function' || typeof FormDataImpl !== 'function')
    throw new Error('Fetch and FormData are required');

  // multipart/form-data avoids a CORS preflight. no-cors makes the response opaque.
  // The browser cannot inspect HTTP status or Discord rate-limit headers.
  const body = new FormDataImpl();
  body.append('payload_json', JSON.stringify(createWebhookPayload(content)));
  await fetchImpl(normalized, {
    method: 'POST',
    mode: 'no-cors',
    body,
    keepalive
  });
  return { dispatched: true };
}
