import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { guidanceFor } from '../plugins/night-hotel/guidance.js';
import { FIRST_THREAT_ROOM, planRoom } from '../rooms/night-hotel/room-plan.js';

const at = (message, number, rest = {}) => guidanceFor(message, { number, front: number, ...rest });

test('最初の部屋で目的を、怪異が現れる前の部屋で隠れ方を伝える', () => {
  assert.equal(at('next', 1), 'guide.goal');
  assert.equal(at('next', 2), null);
  assert.equal(at('next', 3), 'guide.learnHiding');
  assert.equal(at('presence', 4), 'guide.firstPresence');
  assert.equal(at('warning', 4), 'guide.firstWarning');
  assert.equal(at('warning', 12), null);
  // 案内のとおり、直前の部屋にはクローゼットがあり、怪異は次の部屋で初めて現れる
  for (let seed = 1; seed < 200; seed++) {
    for (let number = 1; number < FIRST_THREAT_ROOM; number++) assert.equal(planRoom(seed, number).threat, null);
    assert.ok(planRoom(seed, FIRST_THREAT_ROOM - 1).closets > 0);
    assert.ok(planRoom(seed, FIRST_THREAT_ROOM).threat && planRoom(seed, FIRST_THREAT_ROOM).closets > 0);
  }
});

test('隠れている間は待つこと、去った後は出てよいことを伝える', () => {
  for (const message of ['presence', 'warning', 'passing', 'rebound']) assert.equal(at(message, 4, { hidden: true }), 'guide.stayHidden');
  assert.equal(at('hidden', 4, { hidden: true }), 'guide.leaveHiding');
});

test('鍵の場所の種類と、拾った後の使い道を伝える', () => {
  assert.equal(at('findKey', 6, { keyPlace: 'side' }), 'guide.findKeySide');
  assert.equal(at('findKey', 5, { keyPlace: 'desk' }), null);
  assert.equal(at('next', 5, { keyPlace: 'desk', hasKey: true }), 'guide.useKey');
  assert.equal(at('next', 5), null);
});

test('ハードでは言い換えず、前の部屋へ戻った人には最前の部屋の案内を出さない', () => {
  for (const message of ['next', 'presence', 'warning', 'hidden']) assert.equal(at(message, 4, { hidden: true, hard: true }), null);
  assert.equal(guidanceFor('next', { number: 1, front: 3 }), null);
});

test('案内の文は、どちらの言語にもある', () => {
  const source = readFileSync(new URL('../plugins/night-hotel/guidance.js', import.meta.url), 'utf8');
  const keys = new Set(source.match(/guide\.\w+/g));
  for (const lang of ['ja_jp', 'en_us']) {
    const texts = JSON.parse(readFileSync(new URL(`../plugins/night-hotel/lang/${lang}.json`, import.meta.url), 'utf8'));
    for (const key of keys) assert.ok(texts[`hotel.${key}`], `${lang}: ${key}`);
  }
});
