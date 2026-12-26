import assert from 'node:assert/strict';
import test from 'node:test';
import { createRenderActivity } from '../src/player/render-activity.js';

test('動いている間だけ描画を続け、予約は時刻が変わったときだけ取り直す', () => {
  const log = [];
  let time = 0;
  const activity = createRenderActivity({
    keepRendering: (reason) => { log.push(`keep ${reason}`); return () => log.push(`release ${reason}`); },
    scheduleAt: (at, reason) => { log.push(`at ${at} ${reason}`); return () => log.push(`cancel ${at}`); }
  }, { now: () => time });
  activity.hold('move', true);
  activity.hold('move', true);
  activity.hold('move', false);
  activity.hold('move', false);
  assert.deepEqual(log.splice(0), ['keep move', 'release move']);
  activity.wakeIn('blink', 1000);
  time = 100;
  activity.wakeIn('blink', 900);
  assert.deepEqual(log.splice(0), ['at 1000 blink']);
  activity.wakeIn('blink', 2000);
  activity.wakeIn('blink', null);
  assert.deepEqual(log.splice(0), ['cancel 1000', 'at 2100 blink', 'cancel 2100']);
  activity.hold('move', true);
  activity.wakeIn('blink', 500);
  log.length = 0;
  activity.stop();
  activity.stop();
  assert.deepEqual(log, ['cancel 600', 'release move']);
});
