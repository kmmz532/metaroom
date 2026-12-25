import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPluginConfig, mergeConfig } from '../src/config.js';
import { createTranslator, localeFromLanguage } from '../src/i18n.js';

test('設定はオブジェクトの中身ごとに重ね、配列は置き換える', () => {
  const base = { size: 2, colors: ['red', 'blue'], sound: { volume: 0.5, enabled: true } };
  const merged = mergeConfig(base, { colors: ['green'], sound: { volume: 0.2 } });
  assert.deepEqual(merged, { size: 2, colors: ['green'], sound: { volume: 0.2, enabled: true } });
  assert.deepEqual(base.sound, { volume: 0.5, enabled: true });
});

test('返った設定を変更しても既定値と上書き側は変わらない', () => {
  const defaults = { sound: { volume: 0.5 }, colors: [{ name: 'red' }] };
  const override = { sound: { enabled: true } };
  const merged = mergeConfig(defaults, override);
  merged.sound.volume = 0;
  merged.sound.enabled = false;
  merged.colors[0].name = 'blue';
  assert.deepEqual(defaults, { sound: { volume: 0.5 }, colors: [{ name: 'red' }] });
  assert.deepEqual(override, { sound: { enabled: true } });
});

test('上書き用の設定ファイルがなければ既定値を使う', async () => {
  const defaults = { limit: 3 };
  const urls = [];
  const fetcher = async (url, fallback) => {
    urls.push(url);
    return url.endsWith('chat.json') ? { limit: 5 } : fallback;
  };
  const configBase = 'https://example.test/config/';
  assert.deepEqual(await loadPluginConfig('chat', defaults, { configBase, fetcher }), { limit: 5 });
  assert.deepEqual(await loadPluginConfig('emotes', defaults, { configBase, fetcher }), { limit: 3 });
  assert.deepEqual(urls, ['https://example.test/config/chat.json', 'https://example.test/config/emotes.json']);
  assert.deepEqual(await loadPluginConfig('chat', defaults), { limit: 3 });
});

test('言語を選び、ない文字列は既定の言語かキーで表示する', () => {
  assert.equal(localeFromLanguage('en-US', ['ja_jp', 'en_us']), 'en_us');
  assert.equal(localeFromLanguage('en-GB', ['ja_jp', 'en_us']), 'en_us');
  assert.equal(localeFromLanguage('fr', ['ja_jp', 'en_us']), 'ja_jp');

  const i18n = createTranslator('en_us');
  i18n.add('ja_jp', { 'chat.send': '送信', 'chat.count': '{n}件' });
  i18n.add('en_us', { 'chat.send': 'Send' });
  assert.equal(i18n.t('chat.send'), 'Send');
  assert.equal(i18n.t('chat.count', { n: 3 }), '3件');
  assert.equal(i18n.t('chat.unknown'), 'chat.unknown');
});
