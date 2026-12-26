import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoom } from '../../test/support/entity-room.mjs';
import { Quiz } from '../rooms/ai-test-room/quiz.js';
import { drawStudyQuestions } from '../rooms/ai-test-room/study-quiz.js';
import { createSpiQuestionOrder } from '../rooms/ai-test-room/spi-questions.js';

const ID = 'quiz';
// 正解はいつも1
const open = (options) => {
  const room = createRoom((place) => place(ID, new Quiz({ draw: drawStudyQuestions, answerOf: () => 1 }), { prompts: false }), options);
  const act = (who, name, value) => { room.screens[who].service.perform(ID, name, value); };
  const agree = () => {
    const states = Object.values(room.screens).map((screen) => screen.state(ID));
    for (const state of states) assert.deepEqual(state, states[0]);
    return states[0];
  };
  return { ...room, act, agree };
};

test('参加者が始めても問題の順番が揃い、全員が答えると正解を示して得点を加える', () => {
  const { act, run, agree } = open();
  act('a', 'advance'); run(20);
  const { phase, order } = agree();
  assert.equal(phase, 'question');
  assert.deepEqual([...order.slice(0, 4)].sort(), [0, 1, 2, 3]);
  act('a', 'answer', 1); run(20);
  assert.equal(agree().phase, 'question');
  act('host', 'answer', 2); act('a', 'answer', 3); run(20); // 答え直しは無効
  assert.equal(agree().phase, 'reveal');
  assert.deepEqual(agree().scores, { host: 0, a: 100 });
  act('host', 'advance'); run(20);
  act('a', 'answer', 1); act('host', 'answer', 1); run(20);
  assert.deepEqual(agree().scores, { host: 100, a: 220 });
});

test('時間切れで正解を示し、答えなかった人は次から待たない。答えれば参加に戻る', () => {
  const { act, run, agree, stats } = open();
  act('host', 'advance'); run(20);
  act('host', 'answer', 1); run(20);
  const before = stats.messages;
  run(30 * 25);
  assert.equal(agree().phase, 'question');
  assert.ok(stats.messages - before < 5, `待つ間の送信 ${stats.messages - before} 件`);
  run(30 * 6);
  assert.equal(agree().phase, 'reveal');
  act('host', 'advance'); run(20);
  act('host', 'answer', 1); run(20);
  assert.equal(agree().phase, 'reveal');
  act('host', 'advance'); run(20);
  act('a', 'answer', 1); run(20);
  assert.equal(agree().phase, 'question');
  act('host', 'answer', 1); run(20);
  act('host', 'advance'); run(20);
  assert.deepEqual([...agree().waiting].sort(), ['a', 'host']);
});

test('途中から参加しても今の問題から答えられ、退出した人を待たない', () => {
  const { act, run, agree, join, leave, screens, host } = open();
  act('host', 'advance'); run(20);
  join('b'); run(30);
  assert.equal(agree().phase, 'question');
  act('b', 'answer', 1); act('host', 'answer', 1); run(20);
  assert.equal(agree().phase, 'question');
  leave('a'); delete screens.a; run(20);
  assert.equal(host.state(ID).phase, 'reveal');
  assert.deepEqual(agree().scores, { host: 100, b: 100 });
});

test('最後の問題の後に結果を示し、続けると得点を引き継いで次の段階へ進む', () => {
  const { act, run, agree } = open({ guests: [] });
  for (let i = 0; i < 5; i++) { act('host', 'advance'); run(2); act('host', 'answer', 1); run(2); }
  act('host', 'advance'); run(2);
  assert.equal(agree().phase, 'finished');
  const { host } = agree().scores;
  act('host', 'advance'); run(2);
  assert.equal(agree().level, 2);
  assert.equal(agree().scores.host, host);
  assert.ok(agree().order.every((id) => id >= 4 && id < 8));
});

test('SPIの問題は、重ならない10問を選ぶ', () => {
  assert.equal(new Set(createSpiQuestionOrder()).size, 10);
});
