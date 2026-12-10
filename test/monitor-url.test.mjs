import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeUrl, youtubeEmbedUrl } from '../src/plugins/monitor/monitor-url.js';

test('normalizeUrl は https:// を補う', () => {
  assert.equal(normalizeUrl(' example.com '), 'https://example.com');
  assert.equal(normalizeUrl('http://example.com/a'), 'http://example.com/a');
  assert.equal(normalizeUrl('  '), null);
});

test('youtubeEmbedUrl は動画の URL を埋め込み用にする', () => {
  assert.equal(youtubeEmbedUrl('https://youtu.be/abc_DEF-1?t=1m30s'), 'https://www.youtube.com/embed/abc_DEF-1?start=90');
  assert.equal(
    youtubeEmbedUrl('https://www.youtube.com/watch?v=xyz&list=PL1'),
    'https://www.youtube.com/embed/xyz?list=PL1'
  );
  assert.equal(youtubeEmbedUrl('https://example.com/watch?v=xyz'), null);
  assert.equal(youtubeEmbedUrl('not a url'), null);
});
