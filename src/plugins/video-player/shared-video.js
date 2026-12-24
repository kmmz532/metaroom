import { EntityObject } from '../../world/entity/entity-object.js';
import { mediaSource } from './media-source.js';

const MAX_POSITION = 864000;

// Do not publish signed URLs, credentials or fragments.
export function sharedSource(value) {
  const source = mediaSource(value);
  if (!source || source.url.length > 2048) return null;
  const url = new URL(source.url);
  return source.kind !== 'video' || (!url.search && !url.hash) ? source.url : null;
}

export function validPlayback(value) {
  return value === null || (typeof value?.url === 'string' && sharedSource(value.url) === value.url &&
    Number.isFinite(value.position) && value.position >= 0 && value.position <= MAX_POSITION &&
    typeof value.paused === 'boolean' && Number.isSafeInteger(value.at) && value.at >= 0);
}

export function positionAt(state, now = Date.now(), duration = Infinity) {
  const elapsed = state.paused ? 0 : Math.max(0, (now - state.at) / 1000);
  return Math.min(MAX_POSITION, duration, state.position + elapsed);
}

export function playbackState(url, position = 0, paused = false, at = Date.now()) {
  return { url, position: Math.min(MAX_POSITION, Math.max(0, position)), paused, at };
}

// 部屋の再生位置。各自のプレーヤーの状態（表示・読み込み・自動再生の可否）には影響されない。
// 基準時刻 at は、操作した人の画面が決めて渡す
export class SharedVideo extends EntityObject {
  static state = { playback: null };
  static actions = {
    play: { accepts: value => value !== null && validPlayback(value), reach: Infinity },
    control: { accepts: value => value !== null && validPlayback(value), reach: Infinity },
    stop: { when: () => false, reach: Infinity }
  };
  play(_player, playback) { this.state.playback = playback; }
  // 再生位置と一時停止の変更。別の動画に切り替わった後なら、何も変えない
  control(_player, playback) {
    if (this.state.playback?.url !== playback.url) return this.refuse('video-player.changed');
    this.state.playback = playback;
  }
  stop() { this.state.playback = null; }
}
