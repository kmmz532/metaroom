import test from 'node:test';
import assert from 'node:assert/strict';
import { mediaSource } from '../src/plugins/video-player/media-source.js';
import daylight, { daylightAt } from '../src/plugins/daylight/index.js';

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

test('daylight follows the simulation clock and invalidates only when lighting changes', () => {
  let hour = 12;
  const handlers = new Map();
  const changes = [];
  let invalidations = 0;
  const plugin = daylight({ now: () => new Date(2026, 5, 21, hour) });
  const api = plugin.setup({
    hooks: {
      on(name, fn) { handlers.set(name, fn); },
      emit(name, state) { if (name === 'daylight:change') changes.push(state); }
    },
    invalidate() { invalidations++; }
  });

  assert.equal(handlers.has('frame'), false);
  assert.equal(handlers.has('simulation:tick'), true);
  assert.equal(api.state().night, 0);
  assert.equal(invalidations, 1);

  handlers.get('simulation:tick')(1);
  assert.equal(invalidations, 1);

  hour = 18;
  handlers.get('simulation:tick')(1);
  assert.ok(Math.abs(api.state().night - 0.5) < 1e-9);
  assert.equal(changes.length, 2);
  assert.equal(invalidations, 2);
});

test('choicePref stores a choice, matches select strings and lists one settings item', async () => {
  const { choicePref } = await import('../src/prefs.js');
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  let filter;
  const changes = [];
  const pref = choicePref({ hooks: { filter: (_name, fn) => { filter = fn; } }, name: 'test-distance', choices: [0, 10, 20], label: 'Distance', onChange: (v) => changes.push(v) });
  assert.equal(pref.get(), 0);
  pref.set('20');
  assert.equal(pref.get(), 20);
  pref.set('99');
  assert.deepEqual(changes, [20]);
  const [item] = filter([]);
  assert.equal(item.value(), '20');
  assert.deepEqual(Object.keys(item.options), ['0', '10', '20']);
  assert.equal(JSON.parse([...store.values()][0]), 20);
  delete globalThis.localStorage;
});
