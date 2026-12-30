import assert from 'node:assert/strict';
import test from 'node:test';
import { hasTone, renderTone } from '../src/plugins/audio/tones.js';

test('内蔵の効果音は、音割れのないWAVになる', () => {
  for (const name of ['audio/switch', 'audio/success', 'audio/error', 'audio/unlock', 'audio/door', 'audio/chime', 'audio/clack', 'audio/hiss', 'audio/rumble', 'audio/motor:3', 'audio/motor:9', 'audio/motor:45', 'audio/notes:A4', 'audio/notes@0.17:A5 F5 A5', 'audio/notes:C4 E4 - G#5']) {
    assert.ok(hasTone(name));
    const view = new DataView(renderTone(name));
    assert.equal(view.getUint32(40, true), view.byteLength - 44);
    let peak = 0;
    for (let i = 44; i < view.byteLength; i += 2) peak = Math.max(peak, Math.abs(view.getInt16(i, true)));
    assert.ok(peak > 3000 && peak < 32767, `${name}: ${peak}`);
  }
  for (const name of ['audio/unknown', 'audio/notes:', 'audio/notes:H4', 'audio/notes:-', 'audio/notes@0:A4', 'audio/notes@9:A4', 'audio/motor:4', 'audio/motor:47', 'audio/motor:']) assert.equal(hasTone(name), false);
});

test('繰り返す音は、終わりから始まりへ途切れずに続く', () => {
  for (const name of ['audio/rumble', 'audio/motor:9', 'audio/motor:27']) {
    const view = new DataView(renderTone(name)), at = (i) => view.getInt16(44 + i * 2, true), count = (view.byteLength - 44) / 2;
    let step = 0;
    for (let i = 1; i < count; i++) step = Math.max(step, Math.abs(at(i) - at(i - 1)));
    assert.ok(Math.abs(at(0) - at(count - 1)) <= step, name);
  }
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
