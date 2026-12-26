import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom } from './support/entity-room.mjs';
import { playbackState, positionAt, sharedSource, SharedVideo, validPlayback } from '../src/plugins/video-player/shared-video.js';
import { navigateScreenUrl } from '../src/plugins/video-player/browser.js';
import { mediaSource } from '../src/plugins/video-player/media-source.js';
import { createFollower, niconicoControls, youtubeControls } from '../src/plugins/video-player/media-controls.js';

const youtube = sharedSource('https://youtu.be/abcdefghijk');
const nico = sharedSource('https://www.nicovideo.jp/watch/sm9');
const native = sharedSource('https://example.com/video.mp4');

const settle = () => new Promise(resolve => setImmediate(resolve));

const room = (options) => createRoom((place) => place('video', new SharedVideo()), options);
const playback = (one) => one.state('video').playback;

test('途中参加者も、すべての配信元で現在の動画・位置・一時停止を受け取る', () => {
  for (const url of [youtube, nico, native]) {
    const { host, screens: { a }, join, run } = room();
    host.service.perform('video', 'play', playbackState(url, 14, false, 1000));
    run(20);
    assert.equal(positionAt(playback(a), 5000), 18);
    host.service.perform('video', 'play', playbackState(native, 41, true, 5000));
    run(20);
    const late = join('late');
    run(20);
    for (const one of [a, late]) assert.deepEqual({ ...playback(one) }, playbackState(native, 41, true, 5000));
    host.service.perform('video', 'stop');
    run(20);
    assert.equal(playback(late), null);
  }
});

test('同時に操作しても全員が同じ動画になり、切り替わった後の動画への操作は断る', () => {
  const { host, screens: { a, b }, run } = room({ guests: ['a', 'b'] });
  a.service.perform('video', 'play', playbackState(youtube, 0, false, 1000));
  b.service.perform('video', 'play', playbackState(nico, 0, false, 1000));
  run(20);
  for (const one of [host, a, b]) assert.equal(playback(one).url, nico);
  host.service.perform('video', 'play', playbackState(native, 0, false, 2000));
  a.service.perform('video', 'control', playbackState(nico, 30, true, 2000));
  run(20);
  for (const one of [host, a, b]) assert.deepEqual({ ...playback(one) }, playbackState(native, 0, false, 2000));
  assert.deepEqual(a.notices, ['video-player.changed']);
});

test('signed URLs, noncanonical URLs and invalid playback fields are rejected', () => {
  assert.equal(sharedSource('https://example.com/video.mp4?token=abc'), null);
  assert.equal(sharedSource('https://example.com/video.mp4#private'), null);
  assert.equal(sharedSource('https://a:b@example.com/video.mp4'), null);
  for (const value of [{ url: native, position: Infinity, at: 1, paused: false },
    { url: youtube, position: -1, at: 1, paused: false }, { url: nico, position: 1, at: NaN, paused: false },
    { url: 'https://youtu.be/abcdefghijk', position: 1, at: 1, paused: true }]) assert.equal(validPlayback(value), false);
});

test('hidden/unready follower restores current position on readiness; blocked autoplay never writes shared state', () => {
  const calls = [];
  const state = playbackState(youtube, 20, false, 1000);
  let current = state;
  let now = 6000;
  const media = { ready: false, position: 0, duration: 120, paused: true };
  const adapter = { read: () => media, seek: time => calls.push(['seek', time]), play: () => calls.push(['play']), pause: () => calls.push(['pause']), dispose() {} };
  let follower = createFollower(adapter, () => current, () => now);
  follower.sync();
  assert.deepEqual(calls, []);
  media.ready = true;
  follower.sync();
  assert.deepEqual(calls, [['seek', 25], ['play']]);
  follower.sync();
  assert.equal(calls.length, 2);
  assert.equal(current, state);
  // Leaving and re-entering Garden creates a new follower, not a new room timeline.
  follower.dispose();
  now = 11000;
  follower = createFollower(adapter, () => current, () => now);
  follower.sync();
  assert.deepEqual(calls.slice(-2), [['seek', 30], ['play']]);
  current = playbackState(youtube, 8, true, now);
  follower.sync();
  assert.deepEqual(calls.slice(-2), [['seek', 8], ['pause']]);
  now = 40000;
  assert.equal(positionAt(current, now), 8);
});

test('Niconico commands and incoming player messages are scoped to the exact frame and origin', () => {
  let listener;
  let ready = 0;
  let failed = 0;
  const win = { addEventListener: (_, cb) => listener = cb, removeEventListener: (_, cb) => { assert.equal(cb, listener); listener = null; } };
  const commands = [];
  const frame = { contentWindow: { postMessage: (...args) => commands.push(args) } };
  const adapter = niconicoControls(frame, 'p1', () => ready++, () => failed++, win);
  const send = (eventName, data, override = {}) => listener({
    origin: 'https://embed.nicovideo.jp', source: frame.contentWindow,
    data: { sourceConnectorType: 0, playerId: 'p1', eventName, data }, ...override
  });
  send('loadComplete', {}, { origin: 'https://example.org' });
  send('loadComplete', {}, { source: {} });
  send('loadComplete', {}, { data: { sourceConnectorType: 0, playerId: 'another', eventName: 'loadComplete' } });
  assert.equal(ready, 0);
  send('loadComplete', { videoInfo: { lengthInSeconds: 100 } });
  send('playerMetadataChange', { currentTime: 20, duration: 100, isVideoMetaDataLoaded: true });
  send('playerStatusChange', { playerStatus: 2 });
  assert.equal(ready, 2);
  assert.deepEqual(adapter.read(), { ready: true, position: 20, duration: 100, paused: false });
  adapter.seek(30);
  adapter.play();
  adapter.pause();
  assert.deepEqual(commands.map(([m, origin]) => [m.eventName, m.data, origin]), [
    ['seek', { time: 30 }, 'https://embed.nicovideo.jp'], ['play', undefined, 'https://embed.nicovideo.jp'], ['pause', undefined, 'https://embed.nicovideo.jp']
  ]);
  send('error', {});
  assert.equal(failed, 1);
  adapter.dispose();
  assert.equal(listener, null);
});

test('YouTube official adapter waits for readiness and forwards commands', async () => {
  let events;
  let ready = 0;
  const calls = [];
  const win = { YT: { Player: class {
    constructor(_frame, options) { events = options.events; queueMicrotask(() => events.onReady({ target: this })); }
    getCurrentTime() { return 12; }
    getDuration() { return 90; }
    getPlayerState() { return 1; }
    seekTo(...args) { calls.push(args); }
    playVideo() { calls.push('play'); }
    pauseVideo() { calls.push('pause'); }
    destroy() { calls.push('destroy'); }
  } } };
  const adapter = youtubeControls({}, () => ready++, () => assert.fail(), win, {});
  assert.equal(adapter.read().ready, false);
  await settle();
  assert.equal(ready, 1);
  assert.deepEqual(adapter.read(), { ready: true, position: 12, duration: 90, paused: false });
  adapter.seek(42);
  adapter.play();
  adapter.pause();
  adapter.dispose();
  assert.deepEqual(calls, [[42, true], 'play', 'pause', 'destroy']);
});

test('entering YouTube in the browser routes through shared video instead of a local iframe', async () => {
  const played = [], navigated = [];
  const play = async url => { played.push(url); return true; };
  const navigate = url => { navigated.push(url); return true; };
  assert.equal(await navigateScreenUrl('youtu.be/abcdefghijk', mediaSource, play, navigate), true);
  assert.equal(await navigateScreenUrl('https://www.youtube.com/watch?v=abcdefghijk', mediaSource, play, navigate), true);
  assert.equal(await navigateScreenUrl('https://example.org/', mediaSource, play, navigate), true);
  assert.equal(played.length, 2);
  assert.deepEqual(navigated, ['https://example.org/']);
  assert.equal(await navigateScreenUrl('youtu.be/abcdefghijk', mediaSource, async () => false, navigate), false);
  assert.equal(navigated.length, 1);
});
