import { positionAt } from './shared-video.js';

// All times in seconds. The provider layer never writes the room state.
export function nativeControls(video, ready, blocked = () => {}) {
  let wantsPlay = false;
  video.addEventListener('loadedmetadata', ready);
  return {
    read: () => ({ ready: video.readyState >= 1, position: video.currentTime, duration: video.duration, paused: video.paused }),
    seek: time => { video.currentTime = time; },
    play: () => {
      wantsPlay = true;
      video.play().catch(error => {
        if (wantsPlay && error?.name === 'NotAllowedError') {
          if (!video.muted) { video.muted = true; video.play().catch(() => {}); }
          blocked();
        }
      });
    },
    pause: () => { wantsPlay = false; video.pause(); },
    unmute: () => { video.muted = false; },
    dispose: () => { wantsPlay = false; video.removeEventListener('loadedmetadata', ready); }
  };
}

let youtubePromise;
function youtubeAPI(win, doc) {
  if (win.YT?.Player) return Promise.resolve(win.YT);
  if (!youtubePromise) {
    youtubePromise = new Promise((resolve, reject) => {
      const script = doc.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      let timer;
      let timeout;
      function cleanup() { clearInterval(timer); clearTimeout(timeout); script.removeEventListener('error', fail); }
      function fail() { cleanup(); script.remove(); reject(new Error('YouTube IFrame API unavailable')); }
      script.addEventListener('error', fail, { once: true });
      timer = setInterval(() => { if (win.YT?.Player) { cleanup(); resolve(win.YT); } }, 50);
      timeout = setTimeout(fail, 15000);
      doc.head.append(script);
    }).catch(error => { youtubePromise = null; throw error; });
  }
  return youtubePromise;
}

export function youtubeControls(frame, ready, failed, win = window, doc = document, blocked = () => {}) {
  let player;
  let usable = false;
  let disposed = false;
  let wantsPlay = false;
  // https://developers.google.com/youtube/iframe_api_reference
  youtubeAPI(win, doc).then(YT => {
    if (disposed) return;
    player = new YT.Player(frame, { events: {
      onReady: event => { if (!disposed) { player = event.target; usable = true; ready(); } },
      onError: () => { if (!disposed) failed(); },
      onAutoplayBlocked: () => {
        if (disposed || !usable || !wantsPlay) return;
        if (!player.isMuted()) { player.mute(); player.playVideo(); }
        blocked();
      }
    } });
  }).catch(() => { if (!disposed) failed(); });
  return {
    read: () => ({ ready: usable, position: usable ? player.getCurrentTime() : 0,
      duration: usable ? player.getDuration() : NaN, paused: usable ? player.getPlayerState() !== 1 : true }),
    seek: time => player.seekTo(time, true),
    play: () => { wantsPlay = true; player.playVideo(); },
    pause: () => { wantsPlay = false; player.pauseVideo(); },
    unmute: () => { if (usable) player.unMute(); },
    dispose() { disposed = true; usable = false; player?.destroy(); }
  };
}

// Unofficial Niconico postMessage protocol, isolated here so it can be replaced.
// https://zenn.dev/xpadev/articles/8f742c8f8ce3d0
export function niconicoControls(frame, playerId, ready, failed, win = window) {
  const origin = 'https://embed.nicovideo.jp';
  let usable = false;
  let metadataReady = false;
  let position = 0;
  let duration = NaN;
  let paused = true;
  function send(eventName, data) {
    frame.contentWindow?.postMessage({ sourceConnectorType: 1, playerId, eventName, ...(data ? { data } : {}) }, origin);
  }
  function receive(event) {
    const message = event.data;
    if (event.origin !== origin || event.source !== frame.contentWindow ||
        message?.sourceConnectorType !== 0 || message.playerId !== playerId) return;
    const data = message.data;
    if (message.eventName === 'error') { failed(); return; }
    if (message.eventName === 'loadComplete') {
      if (Number.isFinite(data?.videoInfo?.lengthInSeconds)) duration = data.videoInfo.lengthInSeconds;
    }
    if (message.eventName === 'playerMetadataChange') {
      if (Number.isFinite(data?.currentTime)) position = data.currentTime;
      if (Number.isFinite(data?.duration) && data.duration > 0) duration = data.duration;
      if (!metadataReady && data?.isVideoMetaDataLoaded) {
        metadataReady = true; usable = true; ready();
      }
    }
    if (message.eventName === 'statusChange' || message.eventName === 'playerStatusChange') {
      if ([2, 3, 4].includes(data?.playerStatus)) paused = data.playerStatus !== 2;
    }
    if (!usable && message.eventName === 'loadComplete') { usable = true; ready(); }
  }
  win.addEventListener('message', receive);
  return {
    read: () => ({ ready: usable, position, duration, paused }),
    seek: time => send('seek', { time }),
    play: () => send('play'),
    pause: () => send('pause'),
    dispose: () => win.removeEventListener('message', receive)
  };
}

// Reconcile on metadata/ready, a new shared command, or periodically for drift.
export function createFollower(adapter, getState, clock = Date.now) {
  let applied = null;
  function sync(force = false) {
    const state = getState();
    const media = adapter.read();
    if (!state || !media.ready) return;
    const fresh = applied !== state;
    const duration = Number.isFinite(media.duration) && media.duration > 0 ? media.duration : Infinity;
    const target = positionAt(state, clock(), duration);
    const paused = state.paused || target >= duration;
    // A blocked or buffering client must not repeatedly seek/play or change the room.
    if ((fresh || force || !media.paused || paused) &&
        Number.isFinite(media.position) && Math.abs(media.position - target) > (fresh || force ? 0.25 : 2.5)) adapter.seek(target);
    if (paused) {
      if (fresh || force || !media.paused) adapter.pause();
    } else if (fresh || force) adapter.play();
    applied = state;
  }
  return { sync, retry() { adapter.unmute?.(); sync(true); }, duration: () => adapter.read().duration, dispose: () => adapter.dispose() };
}
