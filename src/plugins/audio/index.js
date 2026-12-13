// 効果音と足音のプラグイン。自分の足音（player:footstep）と参加者の足音（multiplayer:footstep）を鳴らす。
// options は createAudio と同じ（effects・footsteps・volumeKey）。footsteps を省略すると、生成した足音を使用する。
// 戻り値の API: playSfx(name, delay)・playFootstep(run, side, { gain, pan })・volume()・setVolume(value)
import { createAudio } from '../../audio.js';
import { footstepUrls } from './footsteps.js';

export { footstepUrls };

export default function audio({ footsteps, ...options } = {}) {
  return {
    id: 'audio',
    setup(context) {
      const api = createAudio({ ...options, footsteps: footsteps ?? footstepUrls() });
      context.hooks.on('player:footstep', (run, side) => api.playFootstep(run, side));
      context.hooks.on('multiplayer:footstep', (run, side, spatial) => api.playFootstep(run, side, spatial));
      return api;
    }
  };
}
