// モニターのプラグイン（設定と URL の扱い）。画面の表示は移行中のため、利用する側にある
import { mergeConfig } from '../../config.js';
import defaults from './config.json';

export { defaults };
export { normalizeUrl, youtubeEmbedUrl } from './monitor-url.js';

export function monitorConfig(config = {}) {
  return mergeConfig(defaults, config);
}
