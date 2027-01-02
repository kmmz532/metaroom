import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoom } from '../../test/support/entity-room.mjs';
import { isValidFortune, TreeVisits } from '../rooms/ai-test-room/new-year-tree.js';
import { NpcChoice } from '../rooms/ai-test-room/npc.js';
import { AquariumGrowth } from '../rooms/ai-test-room/dream-aquarium.js';
import { WeatherQuest } from '../rooms/ai-test-room/weather-dome.js';
import { MosaicQuest, MemoryQuest } from '../rooms/ai-test-room/workshop-exhibits.js';
import { DiaryQuest, NurseryQuest, applyDiaryAction, applyNurseryAction, diaryClues, nurseryGrowth, nurseryPhase, nurseryTarget, nurseryWaters } from '../rooms/ai-test-room/common-exhibits.js';
import { createQuestSound } from '../rooms/ai-test-room/quest-sound.js';
import { OracleQuest, applyOracleAction, oracleMatched, oracleTarget } from '../rooms/ai-test-room/grok-oracle.js';
import { SandboxQuest, applySandboxAction, sandboxInitialPieces, sandboxMatched, sandboxTarget } from '../rooms/ai-test-room/modular-sandbox.js';
import { ReactionQuest, applyReactionQuestAction, reactionMatches, reactionTarget } from '../rooms/ai-test-room/reaction-table.js';
import { TidalQuest, applyTidalAction, tidalPhase, tidalSwell, tidalTarget } from '../rooms/ai-test-room/tidal-orrery.js';
import { AliasQuest, HarmonographQuest, OpticsQuest, applyOpticsAction, opticsMatched, opticsTarget, PendulumQuest, TapestryQuest, TriptychQuest, WaveQuest, aliasAngles, aliasTarget, applyAliasAction, applyTapestryAction, applyTriptychAction, applyWaveAction, resonanceAngles, resonanceTarget, tapestryGeneration, tapestryTarget, triptychMatched, triptychTarget, waveTarget } from '../rooms/ai-test-room/science-exhibits.js';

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

test('こま撮りの車輪はお題の向きと傾きで押すとクリアし、全員と途中参加に届く', () => {
  const { screens, run, join } = createRoom((place) => place('alias', new AliasQuest(), { prompts: false }));
  // Round 1 asks for forward motion at a 15-degree spoke tilt.
  // Cycling twice reaches it and restarts the wheel upright; the
  // tilt first comes round again four samples (0.72s) later.
  assert.equal(aliasTarget(0).mode, 2);
  assert.ok(Math.abs(aliasTarget(0).tilt - Math.PI / 12) < 1e-9);
  screens.host.service.perform('alias', 'mode');
  run(20);
  screens.a.service.perform('alias', 'mode');
  run(20);
  assert.equal(screens.host.state('alias').mode, 2);
  const anchorAt = screens.host.state('alias').anchorAt;
  // The shared anchor gives every screen the same sampled angle.
  const sampled = aliasAngles(screens.host.state('alias'), anchorAt + 0.8).sampled;
  assert.equal(aliasAngles(screens.a.state('alias'), anchorAt + 0.8).sampled, sampled);
  run(6);
  screens.a.service.perform('alias', 'press');
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    const { mode, round, clears, misses } = one.state('alias');
    assert.deepEqual([mode, round, clears, misses], [2, 1, 1, 0]);
  }
});

test('こま撮りの車輪は切り替えた直後の押下ではクリアせず、傾き違いはミスになる', () => {
  const state = { mode: 0, anchorAt: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  applyAliasAction(state, 'mode', 10);
  applyAliasAction(state, 'mode', 10);
  // Four samples later the tilt matches, but a press inside the
  // first three samples only counts as a miss.
  assert.equal(applyAliasAction(state, 'press', 10.2), false);
  assert.deepEqual([state.clears, state.misses], [0, 1]);
  // At five samples the tilt has moved on to 30 degrees: a miss.
  assert.equal(applyAliasAction(state, 'press', 10.95), false);
  assert.deepEqual([state.clears, state.misses], [0, 2]);
  // At seven samples it is back to 15 degrees: a clear.
  assert.equal(applyAliasAction(state, 'press', 11.3), true);
  assert.deepEqual([state.clears, state.round], [1, 1]);
});

test('織物はお題のルールと種で育てて世代で押すとクリアし、全員と途中参加に届く', () => {
  const { screens, run, join } = createRoom((place) => place('tapestry', new TapestryQuest(), { prompts: false }));
  // Round 1 asks for Rule 110 from the centre seed, pressed at
  // generation 9. Cycling the rule twice reaches it and regrows
  // the pattern; generation 9 comes about 4.4s later.
  assert.deepEqual(tapestryTarget(0), { rule: 2, seed: 0, row: 9 });
  screens.host.service.perform('tapestry', 'rule');
  run(20);
  screens.a.service.perform('tapestry', 'rule');
  run(20);
  assert.equal(screens.host.state('tapestry').rule, 2);
  const anchorAt = screens.host.state('tapestry').anchorAt;
  // The shared anchor gives every screen the same grown rows.
  const generation = tapestryGeneration(screens.host.state('tapestry'), anchorAt + 4.6);
  assert.equal(tapestryGeneration(screens.a.state('tapestry'), anchorAt + 4.6), generation);
  run(135);
  screens.a.service.perform('tapestry', 'press');
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    const { rule, seed, round, clears, misses } = one.state('tapestry');
    assert.deepEqual([rule, seed, round, clears, misses], [2, 0, 1, 1, 0]);
  }
});

test('織物は切り替えた直後の押下ではクリアせず、世代違いはミスになり、種は端で回る', () => {
  const state = { rule: 0, seed: 0, anchorAt: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  applyTapestryAction(state, 'rule', 10);
  applyTapestryAction(state, 'rule', 10);
  // The pattern has only regrown one generation: a miss, even
  // though the rule and seed already match the target.
  assert.equal(applyTapestryAction(state, 'press', 10.1), false);
  assert.deepEqual([state.clears, state.misses], [0, 1]);
  // Generation 9 arrives 4.4s after the regrow: a clear.
  assert.equal(tapestryGeneration(state, 14.6), 9);
  assert.equal(applyTapestryAction(state, 'press', 14.6), true);
  assert.deepEqual([state.clears, state.round], [1, 1]);
  // Shifting the seed past the right edge wraps to the left.
  state.seed = 6;
  applyTapestryAction(state, 'seed', 20);
  assert.equal(state.seed, -6);
});

test('三つの壁画はお題どおりにそろえて押すとクリアし、全員と途中参加に届く', () => {
  const { screens, run, join } = createRoom((place) => place('triptych', new TriptychQuest(), { prompts: false }));
  // Round 1 asks for the moire at 12 degrees and the field
  // opposed; the relief is free. Three turns and one reversal
  // reach it, whoever operates each wall.
  assert.deepEqual(triptychTarget(0), { moire: 3, field: true, relief: null });
  for (let i = 0; i < 3; i++) {
    screens.host.service.perform('triptych', 'moire');
    run(20);
  }
  screens.a.service.perform('triptych', 'field');
  run(20);
  assert.deepEqual(triptychMatched(screens.host.state('triptych')),
    { moire: true, field: true, relief: true });
  screens.a.service.perform('triptych', 'press');
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    const { moire, field, round, clears, misses } = one.state('triptych');
    assert.deepEqual([moire, field, round, clears, misses],
      [3, true, 1, 1, 0]);
  }
});

test('三つの壁画はそろっていない押下はミスで、クリア直後の再押下では次をクリアしない', () => {
  const state = { moire: 0, field: false, relief: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  // The untouched wall does not match the first target.
  assert.equal(applyTriptychAction(state, 'press', 10), false);
  assert.deepEqual([state.clears, state.misses], [0, 1]);
  state.moire = 3;
  state.field = true;
  // The relief is free in round 1, whatever angle it stands at.
  state.relief = 2;
  assert.equal(applyTriptychAction(state, 'press', 11), true);
  assert.deepEqual([state.clears, state.round], [1, 1]);
  // Round 2 asks for a different moire and all three walls, so
  // pressing again with the clearing combination only misses.
  assert.deepEqual(triptychTarget(1), { moire: 2, field: true, relief: 0 });
  assert.equal(applyTriptychAction(state, 'press', 12), false);
  assert.deepEqual([state.clears, state.misses], [1, 2]);
});

test('分光の壁はお題の模様にそろえて押すとクリアし、全員と途中参加に届く', () => {
  const { screens, run, join } = createRoom((place) => place('optics', new OpticsQuest(), { prompts: false }));
  // Round 1 asks only for the spacing; tilt and order are free.
  const first = opticsTarget(0);
  assert.equal(first.tilt, null);
  assert.equal(first.order, null);
  assert.notEqual(first.spacing, 0);
  for (let i = 0; i < first.spacing; i++) {
    screens.host.service.perform('optics', 'spacing');
    run(20);
  }
  assert.deepEqual(opticsMatched(screens.a.state('optics')),
    { spacing: true, tilt: true, order: true });
  screens.a.service.perform('optics', 'press');
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    const { spacing, round, clears, misses } = one.state('optics');
    assert.deepEqual([spacing, round, clears, misses],
      [first.spacing, 1, 1, 0]);
  }
});

test('分光の壁は問が進むと傾きと色順もお題になり、クリア直後の再押下では次をクリアしない', () => {
  const state = { spacing: 0, tilt: 0, order: false,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  // The untouched wall does not match the first target.
  assert.equal(applyOpticsAction(state, 'press', 10), false);
  assert.deepEqual([state.clears, state.misses], [0, 1]);
  state.spacing = opticsTarget(0).spacing;
  assert.equal(applyOpticsAction(state, 'press', 11), true);
  // Round 2 asks for a different spacing plus the tilt, so
  // pressing again with the clearing pattern only misses.
  assert.notEqual(opticsTarget(1).tilt, null);
  assert.equal(opticsTarget(1).order, null);
  assert.equal(applyOpticsAction(state, 'press', 12), false);
  assert.notEqual(opticsTarget(2).order, null);
  // Across many rounds the asked spacing always changes, so no
  // round can clear with the previous round's pattern unchanged.
  for (let round = 0; round < 24; round++)
    assert.notEqual(opticsTarget(round + 1).spacing,
      opticsTarget(round).spacing);
});

test('オラクルはお題の形にそろえて押すとクリアし、全員と途中参加に届く', () => {
  const { screens, run, join } = createRoom((place) => place('oracle', new OracleQuest(), { prompts: false }));
  // Round 1 asks for all three together; the middle orb starts
  // three steps out, so five nudges from another visitor align it.
  assert.deepEqual(oracleTarget(0), [0, 0, 0]);
  assert.deepEqual(oracleMatched(screens.host.state('oracle')),
    [true, false, true]);
  for (let i = 0; i < 5; i++) {
    screens.a.service.perform('oracle', 'nudge', 1);
    run(20);
  }
  assert.deepEqual(oracleMatched(screens.host.state('oracle')),
    [true, true, true]);
  screens.host.service.perform('oracle', 'press');
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    const { offsets, round, clears, misses } = one.state('oracle');
    assert.deepEqual([offsets, round, clears, misses],
      [[0, 0, 0], 1, 1, 0]);
  }
});

test('オラクルは形が相対で判定され、クリア直後の再押下では次をクリアしない', () => {
  const state = { offsets: [0, 3, 0], round: 0, clears: 0,
    misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  // The untouched orbs do not match the first pattern.
  assert.equal(applyOracleAction(state, 'press', 10), false);
  // Aligning at any absolute phase counts: only the shape shows.
  state.offsets = [2, 2, 2];
  assert.equal(applyOracleAction(state, 'press', 11), true);
  // Round 2 asks for a wave, so pressing again only misses.
  assert.deepEqual(oracleTarget(1), [0, 2, 4]);
  assert.equal(applyOracleAction(state, 'press', 12), false);
  assert.deepEqual([state.clears, state.misses], [1, 2]);
  // Across many rounds consecutive patterns always differ, so
  // no round can clear with the previous shape unchanged.
  for (let round = 0; round < 24; round++)
    assert.notDeepEqual(oracleTarget(round + 1),
      oracleTarget(round));
  // A nudge outside the three orbs changes nothing.
  assert.equal(applyOracleAction(state, 'nudge', 13, 3), false);
  assert.deepEqual(state.offsets, [2, 2, 2]);
});

test('モジュラーはブロックの移動・色・リセットが全員と途中参加に届く', () => {
  const { screens, run, join } = createRoom((place) => place('sandbox', new SandboxQuest(), { prompts: false }));
  // Another visitor walks the west block south, then east along
  // the free row; the host sees the same bench.
  screens.a.service.perform('sandbox', 'move', { piece: 4, dx: 0, dz: 1 });
  run(20);
  screens.a.service.perform('sandbox', 'move', { piece: 4, dx: 1, dz: 0 });
  run(20);
  screens.a.service.perform('sandbox', 'color', { piece: 4 });
  run(20);
  assert.deepEqual(screens.host.state('sandbox').pieces[4], [-1, 1, 5, 0]);
  const late = join('b');
  run(40);
  assert.deepEqual(late.state('sandbox').pieces[4], [-1, 1, 5, 0]);
  screens.host.service.perform('sandbox', 'reset');
  run(20);
  for (const one of [screens.host, screens.a, late])
    assert.deepEqual(one.state('sandbox').pieces, sandboxInitialPieces());
});

test('モジュラーはお題の形にそろえて押すとクリアし、再押下では次をクリアしない', () => {
  const state = { pieces: sandboxInitialPieces(), round: 0, clears: 0,
    misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  // The starting shelf is one column west of the first shape.
  assert.equal(sandboxMatched(state), 6);
  assert.equal(applySandboxAction(state, 'press', 10), false);
  // Occupied cells, the grid edge and two-cell steps are refused
  // and leave the block where it stands.
  assert.equal(applySandboxAction(state, 'move', 10,
    { piece: 0, dx: 1, dz: 0 }), false);
  assert.deepEqual(state.pieces[0], [-2, -1, 0, 0]);
  assert.equal(applySandboxAction(state, 'move', 10,
    { piece: 0, dx: -1, dz: 0 }), false);
  assert.equal(applySandboxAction(state, 'move', 10,
    { piece: 0, dx: 2, dz: 0 }), false);
  assert.equal(applySandboxAction(state, 'move', 10,
    { piece: 8, dx: 0, dz: 1 }), false);
  // Walk both west blocks around through the free south row to
  // the east column, completing the shifted shelf.
  for (const [piece, dx, dz] of [
    [4, 0, 1], [4, 1, 0], [4, 1, 0], [4, 1, 0], [4, 1, 0],
    [4, 0, -1], [4, 0, -1],
    [0, 0, 1], [0, 0, 1], [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0],
    [0, 0, -1]
  ]) applySandboxAction(state, 'move', 11, { piece, dx, dz });
  assert.equal(sandboxMatched(state), 8);
  assert.equal(applySandboxAction(state, 'press', 12), true);
  // Round 2 asks for a gate, so pressing again only misses.
  assert.equal(applySandboxAction(state, 'press', 13), false);
  assert.deepEqual([state.clears, state.misses], [1, 2]);
  // Every shape uses all eight blocks and consecutive shapes
  // always differ, so no round can clear unchanged.
  for (let round = 0; round < 24; round++) {
    assert.equal(sandboxTarget(round).length, 8);
    assert.notDeepEqual(sandboxTarget(round + 1),
      sandboxTarget(round));
  }
});

test('反応テーブルはお題の模様と広がりで押すとクリアし、全員と途中参加に届く', () => {
  const { screens, run, join } = createRoom((place) => place('reaction', new ReactionQuest(), { prompts: false }));
  // Round 1 asks for Maze at 38-68% while the table starts on
  // Spots, so the starting pattern cannot clear it unchanged.
  assert.deepEqual(reactionTarget(0), { regime: 2, low: 38, high: 68 });
  screens.a.service.perform('reaction', 'press', { regime: 0, cover: 16 });
  run(20);
  assert.equal(screens.host.state('reaction').misses, 1);
  screens.a.service.perform('reaction', 'press', { regime: 2, cover: 54 });
  run(20);
  assert.equal(screens.host.state('reaction').round, 1);
  const late = join('b');
  run(40);
  assert.deepEqual([late.state('reaction').round, late.state('reaction').clears], [1, 1]);
});

test('反応テーブルは再押下で次をクリアせず、後半は帯が狭くなる', () => {
  const state = { round: 0, clears: 0, misses: 0,
    lastMissAt: -999, celebrateUntil: 0 };
  // Band edges count, outside and the wrong regime do not.
  assert.equal(reactionMatches(state, { regime: 2, cover: 38 }), true);
  assert.equal(reactionMatches(state, { regime: 2, cover: 68 }), true);
  assert.equal(reactionMatches(state, { regime: 2, cover: 37 }), false);
  assert.equal(reactionMatches(state, { regime: 1, cover: 54 }), false);
  assert.equal(applyReactionQuestAction(state, 10, { regime: 2, cover: 54 }), true);
  // Round 2 asks for Coral, so pressing the same measurement
  // again only misses.
  assert.equal(applyReactionQuestAction(state, 11, { regime: 2, cover: 54 }), false);
  assert.deepEqual([state.clears, state.misses], [1, 1]);
  // Consecutive rounds always change regime, including across
  // the narrow second cycle, and its bands are narrower.
  for (let round = 0; round < 24; round++)
    assert.notEqual(reactionTarget(round + 1).regime,
      reactionTarget(round).regime);
  for (let round = 0; round < 4; round++) {
    const wide = reactionTarget(round);
    const narrow = reactionTarget(round + 4);
    assert.equal(narrow.regime, wide.regime);
    assert.ok(narrow.high - narrow.low < wide.high - wide.low);
  }
});

test('共鳴の彫刻はお題の倍音で玉が門を通過するときに押すとクリアし、全員と途中参加に届く', () => {
  const { screens, run, join } = createRoom((place) => place('wave', new WaveQuest(), { prompts: false }));
  // Round 1 asks for harmonic 2. Cycling to it keeps the orbit
  // where it was; the orb reaches the next gate about 2.2s later.
  assert.deepEqual(resonanceTarget(0), { harmonic: 1 });
  screens.host.service.perform('wave', 'harmonic');
  run(20);
  assert.equal(screens.host.state('wave').harmonic, 1);
  const state = screens.host.state('wave');
  // The shared orbit anchor gives every screen the same rotation.
  const yaw = resonanceAngles(state, state.orbitAnchorAt + 1).yaw;
  assert.equal(resonanceAngles(screens.a.state('wave'),
    state.orbitAnchorAt + 1).yaw, yaw);
  run(43);
  screens.a.service.perform('wave', 'resonancePress');
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    const { harmonic, resonanceRound, resonanceClears, resonanceMisses } =
      one.state('wave');
    assert.deepEqual([harmonic, resonanceRound, resonanceClears, resonanceMisses],
      [1, 1, 1, 0]);
  }
});

test('共鳴の彫刻は倍音を切り替えた直後の押下ではクリアせず、門の外はミスになる', () => {
  const state = { harmonic: 0, paused: false, phaseBase: 0, anchorAt: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0,
    orbitYawBase: 0, orbitTiltBase: 0, orbitAnchorAt: 0,
    resonanceRound: 0, resonanceClears: 0, resonanceMisses: 0,
    resonanceLastMissAt: -999, resonanceCelebrateUntil: 0 };
  // At t=10 the orb sits just past a gate; cycling to the target
  // harmonic there must not let an immediate press clear.
  state.orbitYawBase = Math.PI / 2 - 2.5;
  applyWaveAction(state, 'harmonic', 10);
  assert.equal(applyWaveAction(state, 'resonancePress', 10.1), false);
  assert.deepEqual([state.resonanceClears, state.resonanceMisses], [0, 1]);
  // Half a gate later the orb is between gates: a miss.
  const between = 10 + (Math.PI / 4) / 0.6;
  assert.equal(applyWaveAction(state, 'resonancePress', between), false);
  assert.deepEqual([state.resonanceClears, state.resonanceMisses], [0, 2]);
  // At the next gate it clears.
  const atGate = 10 + (Math.PI / 2) / 0.6;
  assert.equal(applyWaveAction(state, 'resonancePress', atGate), true);
  assert.deepEqual([state.resonanceClears, state.resonanceRound], [1, 1]);
});

test('潮汐の天球儀はお題のリズムで満潮に押すとクリアし、全員と途中参加に届く', () => {
  const { screens, run, join } = createRoom((place) => place('tidal', new TidalQuest(), { prompts: false }));
  // Round 1 asks for the spring tide rhythm; direction is free.
  assert.deepEqual(tidalTarget(0), { mode: 1, forward: null });
  screens.host.service.perform('tidal', 'mode');
  run(20);
  const state = screens.host.state('tidal');
  assert.equal(state.mode, 1);
  // The shared anchor gives every screen the same swell.
  assert.equal(tidalSwell(screens.a.state('tidal'), state.anchorAt + 3),
    tidalSwell(state, state.anchorAt + 3));
  // Wait for the next high tide, then another visitor presses.
  let dt = 0.8;
  while (tidalSwell(state, state.anchorAt + dt) < 0.98) dt += 1 / 30;
  run(Math.max(0, Math.round(dt * 30) - 20));
  screens.a.service.perform('tidal', 'press');
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    const { mode, round, clears, misses } = one.state('tidal');
    assert.deepEqual([mode, round, clears, misses], [1, 1, 1, 0]);
  }
});

test('潮汐の天球儀は切り替え直後とクリア直後の再押下はミスで、位相は切り替えで跳ばない', () => {
  const state = { mode: 0, forward: true, basePhase: 0, anchorAt: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, lastPressAt: -999,
    celebrateUntil: 0 };
  applyTidalAction(state, 'mode', 10);
  // The rhythm now matches the target, but pressing at once only
  // ripples: no tide has been watched in the new setting yet.
  assert.equal(applyTidalAction(state, 'press', 10.1), false);
  assert.deepEqual([state.clears, state.misses], [0, 1]);
  let at = 10.8;
  while (tidalSwell(state, at) < 0.99) at += 0.01;
  assert.equal(applyTidalAction(state, 'press', at), true);
  assert.deepEqual([state.clears, state.round], [1, 1]);
  // Round 2 asks for a different rhythm, so pressing again with
  // the clearing setting only misses.
  assert.equal(applyTidalAction(state, 'press', at), false);
  assert.deepEqual([state.clears, state.misses], [1, 2]);
  // Reversing direction carries the phase: no jump, then it runs
  // backwards from where it was.
  const before = tidalPhase(state, 30);
  applyTidalAction(state, 'direction', 30);
  assert.equal(tidalPhase(state, 30), before);
  assert.ok(tidalPhase(state, 31) < before);
});

test('植木鉢はお題の色を咲かせて摘むとクリアし、全員と途中参加に届く', () => {
  const { screens, run, join } = createRoom((place) => place('nursery', new NurseryQuest(), { prompts: false }));
  // Round 1 asks for pink; the seed row starts on amber.
  assert.equal(nurseryTarget(0), 1);
  screens.host.service.perform('nursery', 'seed');
  run(20);
  screens.a.service.perform('nursery', 'tend');
  run(20);
  assert.equal(screens.host.state('nursery').stage, 'seedling');
  // A planted flower's colour is settled: seed cycling does nothing.
  screens.host.service.perform('nursery', 'seed');
  run(20);
  assert.equal(screens.host.state('nursery').planted, 1);
  screens.host.service.perform('nursery', 'tend');
  run(20);
  const state = screens.host.state('nursery');
  // The shared anchor gives every screen the same growth.
  assert.equal(nurseryGrowth(screens.a.state('nursery'), state.anchorAt + 6),
    nurseryGrowth(state, state.anchorAt + 6));
  // Wait for the bloom (12 seconds of growth), then another
  // visitor harvests.
  run(12 * 30);
  assert.equal(nurseryPhase(screens.host.state('nursery'),
    screens.host.state('nursery').anchorAt + 12), 'blooming');
  screens.a.service.perform('nursery', 'tend');
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    const { stage, round, clears, misses, archive } = one.state('nursery');
    assert.deepEqual([stage, round, clears, misses, archive],
      ['empty', 1, 1, 0, [1]]);
  }
});

test('植木鉢は周回で水やりが増えて途中で渇き、違う色はミスで次のお題は変わる', () => {
  const state = { stage: 'empty', seed: 0, planted: 0, waters: 0,
    growthBase: 0, anchorAt: 0, archive: [], harvests: 0,
    round: 4, clears: 2, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  // Round 5 needs three waterings and asks for pink (index 1);
  // plant the starting amber seed instead to check the miss path.
  assert.equal(nurseryWaters(4), 3);
  assert.equal(nurseryTarget(4), 1);
  applyNurseryAction(state, 'tend', 0);
  applyNurseryAction(state, 'tend', 0);
  // Growth pauses thirsty at the first watering's share.
  assert.equal(nurseryPhase(state, 100), 'thirsty');
  assert.ok(Math.abs(nurseryGrowth(state, 100) - 1 / 3) < 1e-9);
  applyNurseryAction(state, 'tend', 100);
  assert.equal(nurseryPhase(state, 200), 'thirsty');
  applyNurseryAction(state, 'tend', 200);
  assert.equal(nurseryPhase(state, 212), 'blooming');
  // Wrong colour: harvested and archived, but a miss, no round up.
  assert.equal(applyNurseryAction(state, 'tend', 212), false);
  assert.deepEqual([state.clears, state.misses, state.round, state.archive],
    [2, 1, 4, [0]]);
  // Harvesting again on the empty pot only plants the next seed;
  // it cannot instantly clear the round it just missed.
  applyNurseryAction(state, 'tend', 212);
  assert.deepEqual([state.stage, state.clears], ['seedling', 2]);
  // The target colour changes every round.
  for (let round = 0; round < 8; round++)
    assert.notEqual(nurseryTarget(round + 1), nurseryTarget(round));
});

test('日記は手がかりのページにしおりを挟むとクリアし、全員と途中参加に届く', () => {
  const { screens, run, join } = createRoom((place) => place('diary', new DiaryQuest(), { prompts: false }));
  // Round 1 asks for a day-2 word; the diary opens on day 1.
  assert.deepEqual(diaryClues(0), [{ page: 1, word: 0 }]);
  screens.host.service.perform('diary', 'turn');
  run(20);
  assert.equal(screens.a.state('diary').page, 1);
  screens.a.service.perform('diary', 'bookmark');
  run(20);
  const late = join('b');
  run(40);
  for (const one of [screens.host, screens.a, late]) {
    const { page, round, clears, misses, step } = one.state('diary');
    assert.deepEqual([page, round, clears, misses, step], [1, 1, 1, 0, 0]);
  }
});

test('日記は周回で手がかりが増え、違うページのしおりは最初からやり直し', () => {
  const state = { page: 0, step: 0, found: [], round: 4,
    clears: 2, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  // Round 5 asks for three words in a row.
  assert.equal(diaryClues(4).length, 3);
  for (const clue of diaryClues(4)) {
    state.page = clue.page;
    applyDiaryAction(state, 'bookmark', 0);
  }
  assert.deepEqual([state.round, state.clears, state.step], [5, 3, 0]);
  // A wrong bookmark loses the words found so far.
  state.page = diaryClues(5)[0].page;
  applyDiaryAction(state, 'bookmark', 1);
  assert.equal(state.step, 1);
  state.page = (diaryClues(5)[1].page + 1) % 3;
  assert.equal(applyDiaryAction(state, 'bookmark', 2), false);
  assert.deepEqual([state.step, state.found, state.misses], [0, [], 1]);
  // No round asks for the same page twice in a row, and the
  // first clue never matches the page the last round cleared
  // on, so clearing always takes a page turn.
  for (let round = 0; round < 24; round++) {
    const clues = diaryClues(round);
    for (let i = 1; i < clues.length; i++)
      assert.notEqual(clues[i].page, clues[i - 1].page);
    assert.notEqual(diaryClues(round + 1)[0].page,
      clues[clues.length - 1].page);
  }
  assert.notEqual(diaryClues(0)[0].page, 0);
});


test('クエストの音は押下・クリア・ミスで鳴り、途中参加では鳴らない', () => {
  const played = [];
  const host = { plugins: { get: () => ({
    playSfx: (name, options) => played.push([name, options])
  }) } };
  const sound = createQuestSound(host, { at: [1, 1, 2], nearby: () => true });
  sound.watch(3, 5); // late join: record only
  assert.deepEqual(played, []);
  sound.press();
  sound.watch(3, 6); // miss
  sound.watch(4, 6); // clear
  sound.watch(4, 6); // no change
  assert.deepEqual(played.map(([name]) => name),
    ['audio/switch', 'audio/error', 'audio/success']);
  assert.ok(played.every(([, options]) =>
    options.shared === false && options.volume > 0));
  const far = createQuestSound(host, { nearby: () => false });
  far.watch(0, 0); far.press(); far.watch(1, 0);
  assert.equal(played.length, 3);
});
