import test from 'node:test';
import assert from 'node:assert/strict';
import { mediaSource } from '../src/plugins/video-player/media-source.js';
import { daylightAt } from '../src/plugins/daylight/index.js';

test('video player accepts YouTube and HTTPS video URLs only', () => {
  const embed = 'https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=1&playsinline=1';
  for (const url of ['https://youtu.be/abcdefghijk', 'https://www.youtube.com/watch?v=abcdefghijk', 'https://youtube.com/shorts/abcdefghijk']) {
    assert.deepEqual(mediaSource(url), { kind: 'youtube', url: embed });
  }
  assert.deepEqual(mediaSource('https://example.org/a.mp4'), { kind: 'video', url: 'https://example.org/a.mp4' });
  for (const url of ['http://example.org/a.mp4', 'https://user:pw@example.org/a.mp4', 'https://youtu.be/short', 'not a url']) {
    assert.equal(mediaSource(url), null);
  }
});

test('daylight is day at noon, night at midnight and dusky at sunset', () => {
  assert.equal(daylightAt(12).night, 0);
  assert.equal(daylightAt(0).night, 1);
  assert.equal(daylightAt(23).night, 1);
  assert.equal(daylightAt(18).dusk, 1);
  assert.equal(daylightAt(12).dusk, 0);
});
