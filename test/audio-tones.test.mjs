import assert from 'node:assert/strict';
import test from 'node:test';
import { hasTone, renderTone } from '../src/plugins/audio/tones.js';

test('内蔵の効果音は、音割れのないWAVになる', () => {
  for (const name of ['audio/switch', 'audio/success', 'audio/error', 'audio/unlock', 'audio/door', 'audio/chime']) {
    assert.ok(hasTone(name));
    const view = new DataView(renderTone(name));
    assert.equal(view.getUint32(40, true), view.byteLength - 44);
    let peak = 0;
    for (let i = 44; i < view.byteLength; i += 2) peak = Math.max(peak, Math.abs(view.getInt16(i, true)));
    assert.ok(peak > 3000 && peak < 32767, `${name}: ${peak}`);
  }
  assert.equal(hasTone('audio/unknown'), false);
});
