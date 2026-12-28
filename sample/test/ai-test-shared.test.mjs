import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoom } from '../../test/support/entity-room.mjs';
import { isValidFortune, TreeVisits } from '../rooms/ai-test-room/new-year-tree.js';
import { NpcChoice } from '../rooms/ai-test-room/npc.js';
import { AquariumGrowth } from '../rooms/ai-test-room/dream-aquarium.js';
import { WeatherQuest } from '../rooms/ai-test-room/weather-dome.js';
import { MosaicQuest } from '../rooms/ai-test-room/workshop-exhibits.js';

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
