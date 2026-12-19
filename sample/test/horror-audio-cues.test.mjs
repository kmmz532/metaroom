import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ambientSoundName, threatWarningSound, warningCueUrl } from '../plugins/night-hotel/api/sound.js';

test('both games reserve warning sounds exclusively for real threat cues', () => {
  const warnings = new Set(['rush', 'echo', 'hush', 'procession', 'listener', 'chase'].map(threatWarningSound));
  assert.equal(warnings.size, 3);
  assert.equal(threatWarningSound('hush'), threatWarningSound('listener'));
  for (let i = 0; i <= 100; i++) {
    const ambient = ambientSoundName(() => i / 100);
    assert.ok(!warnings.has(ambient));
    assert.ok(!['distant-knock', 'distant-moan'].includes(ambient));
  }
});

test('the new listener and returning threat cues are distinct playable WAV files', () => {
  const listener = warningCueUrl('listener'), echo = warningCueUrl('echo');
  assert.notEqual(listener, echo);
  for (const url of [listener, echo]) {
    assert.ok(url.startsWith('data:audio/wav;base64,'));
    const bytes = Buffer.from(url.split(',')[1], 'base64');
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
    assert.equal(bytes.readUInt32LE(40), bytes.length - 44);
    assert.ok(bytes.subarray(44).some(n => n !== 0));
  }
});
