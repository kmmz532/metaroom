import test from 'node:test';
import assert from 'node:assert/strict';
import { StateSync } from '@metaroom/p2p/state-sync.js';
import { SharedLocks } from '@metaroom/p2p/shared-locks.js';
import { createSharedVideo, playbackState, positionAt, sharedSource, validPlayback } from '../src/plugins/video-player/shared-video.js';
import { navigateScreenUrl } from '../src/plugins/monitor/browser.js';
import { mediaSource } from '../src/plugins/video-player/media-source.js';
import { createFollower, niconicoControls, youtubeControls } from '../src/plugins/video-player/media-controls.js';

const key = 'video-player.garden-stage.state';
const youtube = sharedSource('https://youtu.be/abcdefghijk');
const nico = sharedSource('https://www.nicovideo.jp/watch/sm9');
const native = sharedSource('https://example.com/video.mp4');

function room() {
  const peers = new Map();
  const later = (from, to, message) => queueMicrotask(() => {
    const peer = peers.get(to);
    if (!peer) return;
    const connection = { peer: from, send: message => later(to, from, message) };
    if (!peer.locks.receive(connection, structuredClone(message))) peer.sync.receive(structuredClone(message), from, connection);
  });
  function join(id, isHost = false) {
    const broadcast = message => {
      for (const other of peers.keys()) if (other !== id && (isHost || other === 'host')) later(id, other, message);
    };
    const locks = new SharedLocks({ broadcast, sendHost: message => later(id, 'host', message), isHost: () => isHost, self: () => id });
    const sync = new StateSync({
      broadcast, send: (c, m) => c.send(m), isHost: () => isHost, isConnected: () => peers.size > 1,
      authorize: (key, sender) => locks.owner(key) === sender
    });
    const received = [];
    const video = createSharedVideo({
      key, define: (key, spec) => { sync.register(key, spec); return () => sync.fields.delete(key); },
      multiplayer: () => ({ locks, isConnected: () => peers.size > 1, flush: async key => { sync.tick(); return sync.settled(key); } }),
      changed: value => received.push(value)
    });
    const peer = { locks, sync, video, received };
    peers.set(id, peer);
    if (!isHost) {
      const host = peers.get('host');
      const connection = { peer: id, send: message => later('host', id, message) };
      host.sync.initial(connection);
      host.locks.initial(connection);
      host.sync.snapshot();
      sync.snapshot();
    }
    return peer;
  }
  return { join, drop: id => { peers.delete(id); peers.get('host').locks.drop(id); } };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('late join restores a single current source, position and play/pause snapshot for every provider', async () => {
  for (const url of [youtube, nico, native]) {
    const network = room();
    const host = network.join('host', true);
    // host is alone and the video was started before the guest connects
    await host.video.edit(() => playbackState(url, 14, false, 1000));
    const guest = network.join('guest');
    await settle();
    assert.deepEqual(guest.video.read(), host.video.read());
    assert.equal(positionAt(guest.video.read(), 5000), 18);
    // Changing to a different URL and pausing is one atomic snapshot.
    await host.video.edit(() => playbackState(native, 41, true, 5000));
    const late = network.join('late');
    await settle();
    assert.deepEqual(guest.video.read(), late.video.read());
    assert.equal(positionAt(late.video.read(), 60000), 41);
    await host.video.edit(() => null);
    await settle();
    assert.equal(late.video.read(), null);
  }
});

test('host and guests honor the same lock; rejected requests cannot replace the shared source', async () => {
  const network = room();
  const host = network.join('host', true);
  const guest = network.join('guest');
  const observer = network.join('observer');
  await settle();
  assert.equal(await guest.locks.acquire(key), true);
  assert.equal(await host.video.edit(() => playbackState(youtube)), false);
  assert.equal(await observer.video.edit(() => playbackState(nico)), false);
  assert.equal(await guest.video.edit(() => playbackState(native, 52, true)), true);
  await settle();
  assert.deepEqual(observer.video.read(), guest.video.read());
  assert.deepEqual(host.video.read(), guest.video.read());
  assert.equal(host.locks.owner(key), null);
  assert.equal(await observer.locks.acquire(key), true);
  network.drop('observer');
  assert.equal(host.locks.owner(key), null);
  assert.equal(await host.video.edit(() => playbackState(nico)), true);
  await settle();
  assert.equal(guest.video.read().url, nico);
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
