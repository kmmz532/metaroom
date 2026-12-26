import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoom } from '../../test/support/entity-room.mjs';
import { CompanionProfile } from '../../extrapack/src/plugins/ai-companion/profile.js';

test('仲間の名前と見た目は、仲間を動かしている参加者だけが決め、途中参加者にも届く', () => {
  const { host, screens: { a }, run, join } = createRoom((place) => place('profile', new CompanionProfile((v) => typeof v.name === 'string')));
  host.service.perform('profile', 'set', { name: 'ゲスト用', value: undefined });
  run(20);
  a.service.perform('profile', 'set', { name: '別名' });
  host.service.perform('profile', 'set', { name: 1 });
  run(20);
  const late = join('late');
  run(20);
  for (const one of [host, a, late]) assert.deepEqual({ ...one.state('profile').profile }, { name: 'ゲスト用' });
  assert.deepEqual(a.notices, ['object.held']);
});
