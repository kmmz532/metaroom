// player-control 標準プラグインの入口。実体の作り方は plugin.js、
// 移動・視点・アバターの実装は src/player/player.js（createPlayer）。
import { createPlayer } from '../../player/player.js';
import { createPlayerControlPlugin } from './plugin.js';

export { createPlayerControlPlugin };
export default createPlayerControlPlugin(createPlayer);
