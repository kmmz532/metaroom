import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoom } from '../../test/support/entity-room.mjs';
import { isValidFortune, TreeVisits } from '../rooms/ai-test-room/new-year-tree.js';
import { NpcChoice } from '../rooms/ai-test-room/npc.js';
import { AquariumGrowth } from '../rooms/ai-test-room/dream-aquarium.js';
import { WeatherQuest } from '../rooms/ai-test-room/weather-dome.js';
import { MosaicQuest, MemoryQuest } from '../rooms/ai-test-room/workshop-exhibits.js';
import { HarmonographQuest, PendulumQuest, WaveQuest, applyWaveAction, waveTarget } from '../rooms/ai-test-room/science-exhibits.js';

test('おみくじは参加者の画面でもHostの結果だけを示し、開いている間は引き直せない', () => {
  const shown = { host: [], a: [] };
  let made = 0;
  const { screens, run } = createRoom((place) => {
    const visits = new TreeVisits(), log = shown[['host', 'a'][made++]] ?? [];
    place('tree', visits, { prompts: false, onChange: () => { if (visits.state.fortune) log.push(JSON.stringify(visits.state.fortune)); } });
  });
  screens.a.service.perform('tree', 'draw');
  run(20);
  screens.host.service.perform('tree', 'draw');
  run(20);
  assert.ok(isValidFortune(screens.a.state('tree').fortune));
  assert.equal(screens.host.state('tree').drawn, 1);
  assert.equal(new Set([...shown.host, ...shown.a]).size, 1);
  run(100);
  screens.host.service.perform('tree', 'draw');
  run(20);
  assert.equal(screens.a.state('tree').drawn, 2);
});

test('同時に鐘をついても数が揃い、途中参加でも絵馬と鐘の数が届く', () => {
  const { screens, run, join } = createRoom((place) => place('tree', new TreeVisits(), { prompts: false }));
  for (const one of ['host', 'a']) screens[one].service.perform('tree', 'ring');
  for (let i = 0; i < 30; i++) screens.a.service.perform('tree', 'wish', i % 6);
  run(40);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    const { bell, wished, wishes } = one.state('tree');
    assert.deepEqual([bell, wished, wishes.length], [2, 30, 24]);
  }
});

test('NPCのアバターは誰が選んでも全員に届き、一覧にないアバターは選べない', () => {
  const { screens, run, join } = createRoom((place) => place('npc', new NpcChoice(['pixel', 'voxel']), { state: { avatarId: 'pixel' }, prompts: false }));
  screens.a.service.perform('npc', 'choose', 'voxel');
  run(20);
  screens.a.service.perform('npc', 'choose', 'unknown');
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) assert.equal(one.state('npc').avatarId, 'voxel');
});

test('水槽の餌やりは全員で同じ魚を育て、食べている間は重ねてまけない', () => {
  const { screens, run, join } = createRoom((place) => place('aquarium', new AquariumGrowth(), { prompts: false }));
  screens.a.service.perform('aquarium', 'feed', { theme: 0, current: 1 });
  run(20);
  // Still eating: a second meal from another visitor changes nothing.
  screens.host.service.perform('aquarium', 'feed', { theme: 1, current: 2 });
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    const { growth, meals, craving } = one.state('aquarium');
    assert.deepEqual([growth, meals], [24, 1]);
    assert.notEqual(craving, 0);
  }
});

test('天気ドームのスタンプは全員で同じ一年を歩み、重複報告では進まない', () => {
  const { screens, run, join } = createRoom((place) => place('weather', new WeatherQuest(), { prompts: false }));
  screens.a.service.perform('weather', 'observe', { weather: 0, wind: 0, precipitating: true });
  screens.host.service.perform('weather', 'observe', { weather: 0, wind: 0, precipitating: true });
  run(20);
  assert.equal(screens.host.state('weather').step, 1);
  screens.a.service.perform('weather', 'observe', { weather: 1, wind: 0, precipitating: true });
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late])
    assert.equal(one.state('weather').step, 2);
});

test('モザイクは全員で同じ盤面を塗り、途中参加にも届く', () => {
  const { screens, run, join } = createRoom((place) => place('mosaic', new MosaicQuest(), { prompts: false }));
  screens.a.service.perform('mosaic', 'paint');
  screens.host.service.perform('mosaic', 'next');
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    // The guest's paint lands after the host moved the cursor.
    assert.equal(one.state('mosaic').tiles.reduce((a, b) => a + b, 0), 1);
    assert.equal(one.state('mosaic').cursor, 1);
  }
});

test('記憶ゲームは全員で同じ順番を見て答え、途中参加にも届く', () => {
  const { screens, run, join } = createRoom((place) => place('memory', new MemoryQuest(), { prompts: false }));
  // A guest starts the game; everyone receives the same sequence.
  screens.a.service.perform('memory', 'press', 0);
  run(20);
  const sequence = screens.host.state('memory').sequence;
  assert.equal(sequence.length, 3);
  assert.deepEqual(screens.a.state('memory').sequence, sequence);
  // Let the flash finish (3 tiles x 0.8s), then host and guest answer
  // the first two tiles between them.
  run(300);
  screens.host.service.perform('memory', 'press', sequence[0]);
  run(20);
  screens.a.service.perform('memory', 'press', sequence[1]);
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    assert.deepEqual(one.state('memory').sequence, sequence);
    assert.equal(one.state('memory').entered, 2);
  }
});

test('ハーモノグラフは比・位相・止める操作が全員に届き、途中参加にも届く', () => {
  const { screens, run, join } = createRoom((place) => place('harmonograph', new HarmonographQuest(), { prompts: false }));
  screens.a.service.perform('harmonograph', 'ratio');
  run(20);
  screens.host.service.perform('harmonograph', 'hold');
  run(20);
  const heldStep = screens.host.state('harmonograph').phaseStep;
  screens.a.service.perform('harmonograph', 'stepPhase');
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    const { ratio, phaseStep, held } = one.state('harmonograph');
    assert.equal(ratio, 1);
    assert.equal(held, true);
    // Stepping while held must actually advance one sixteenth on
    // every screen, not merely agree on the held value.
    assert.equal(phaseStep, (heldStep + 1) % 16);
  }
});

test('振り子は放す操作とクリアが全員に届き、途中参加にも届く', () => {
  const { screens, run, join } = createRoom((place) => place('pendulum', new PendulumQuest(), { prompts: false }));
  // Round 1 asks for a together release; about a second later the
  // three bobs line up on the same side, and a guest presses then.
  screens.host.service.perform('pendulum', 'release');
  run(28);
  screens.a.service.perform('pendulum', 'press');
  run(20);
  // The next round asks for cascade; switching the pattern releases
  // in it for everyone.
  screens.a.service.perform('pendulum', 'mode');
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    const { mode, releasedMode, round, clears, misses } = one.state('pendulum');
    assert.deepEqual([mode, releasedMode, round, clears, misses], [1, 1, 1, 1, 0]);
  }
});

test('定常波はお題の倍音と形で止めるとクリアし、全員と途中参加に届く', () => {
  const { screens, run, join } = createRoom((place) => place('wave', new WaveQuest(), { prompts: false }));
  // Round 1 asks for harmonic 2 at its fullest swell. Cycling to it
  // restarts the phase, so the next swell peaks about 1.57s later;
  // a guest freezes there.
  assert.deepEqual(waveTarget(0), { harmonic: 1, flat: false });
  screens.host.service.perform('wave', 'harmonic');
  run(47);
  screens.a.service.perform('wave', 'observe');
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    const { harmonic, paused, round, clears, misses } = one.state('wave');
    assert.deepEqual([harmonic, paused, round, clears, misses], [1, true, 1, 1, 0]);
  }
});

test('定常波は切り替えた直後の凍結ではクリアせず、形が違う凍結はミスになる', () => {
  const state = { harmonic: 0, paused: false, phaseBase: 0, anchorAt: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  // Cycling resets the phase to a full swell; freezing at once
  // only observes, even though the shape already matches.
  applyWaveAction(state, 'harmonic', 10);
  assert.equal(applyWaveAction(state, 'observe', 10.1), false);
  assert.deepEqual([state.clears, state.misses, state.paused], [0, 0, true]);
  // Resume and freeze while the string is flat: a miss, and the
  // wave stays frozen so the wrong shape can be looked at.
  applyWaveAction(state, 'observe', 11);
  const flatAt = 11 + 3 * Math.PI / 8 - 0.1; // harmonic 2 crosses flat here
  assert.equal(applyWaveAction(state, 'observe', flatAt), false);
  assert.deepEqual([state.clears, state.misses, state.paused], [0, 1, true]);
});
