import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlayback } from '../src/multiplayer/playback.js';

// 送り手の時刻で見た、表示している位置
const shownTime = ({ from, to, mix }) => from.time + (to.time - from.time) * mix;

for (const [name, step] of [
  ['advance(dt)', (playback, dt) => playback.advance(dt)],
  ['advanceTo()', (playback) => playback.advanceTo()]
])
  test(`${name}: 状態が届いたフレームでも、再生の速さは変わらない`, () => {
    let time = 0;
    const playback = createPlayback({ now: () => time });
    const speeds = [];
    let last = null;
    for (let i = 0; i < 300; i++) {
      time = (i * 1000) / 60;
      if (i % 6 === 0) playback.push({ time });
      const shown = shownTime(step(playback, 1 / 60));
      if (i > 120) speeds.push((shown - last) / (1000 / 60));
      last = shown;
    }
    assert.ok(Math.min(...speeds) > 0.99 && Math.max(...speeds) < 1.01, `${Math.min(...speeds)}〜${Math.max(...speeds)}`);
  });
