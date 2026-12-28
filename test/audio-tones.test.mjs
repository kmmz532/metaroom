import assert from 'node:assert/strict';
import test from 'node:test';
import { hasTone, renderTone } from '../src/plugins/audio/tones.js';

test('内蔵の効果音は、音割れのないWAVになる', () => {
  for (const name of ['audio/switch', 'audio/success', 'audio/error', 'audio/unlock', 'audio/door', 'audio/chime', 'audio/notes:A4', 'audio/notes:C4 E4 - G#5']) {
    assert.ok(hasTone(name));
    const view = new DataView(renderTone(name));
    assert.equal(view.getUint32(40, true), view.byteLength - 44);
    let peak = 0;
    for (let i = 44; i < view.byteLength; i += 2) peak = Math.max(peak, Math.abs(view.getInt16(i, true)));
    assert.ok(peak > 3000 && peak < 32767, `${name}: ${peak}`);
  }
  for (const name of ['audio/unknown', 'audio/notes:', 'audio/notes:H4', 'audio/notes:-']) assert.equal(hasTone(name), false);
});

test('音名は、書いた高さで鳴る', () => {
  const crossings = (name) => {
    const view = new DataView(renderTone(name));
    let count = 0;
    for (let i = 46; i < 44 + 22050; i += 2) if (view.getInt16(i - 2, true) < 0 && view.getInt16(i, true) >= 0) count++;
    return count;
  };
  assert.ok(Math.abs(crossings('audio/notes:A3') * 2 - 220) <= 8);
  assert.ok(Math.abs(crossings('audio/notes:A4') * 2 - 440) <= 8);
});
