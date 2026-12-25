import test from 'node:test';
import assert from 'node:assert/strict';
import { SPI_QUESTIONS, createSpiQuestionOrder } from '../rooms/ai-test-room/spi-questions.js';

test('SPI問題バンクは100問あり、各問題に4択と正答・解説がある', () => {
  assert.equal(SPI_QUESTIONS.length, 100);
  assert.equal(new Set(SPI_QUESTIONS.map(question => question.id)).size, 100);
  for (const question of SPI_QUESTIONS) {
    assert.ok(question.category);
    assert.ok(question.question);
    assert.equal(question.choices.length, 4, question.id);
    assert.equal(new Set(question.choices).size, 4, question.id);
    assert.ok(Number.isInteger(question.answer), question.id);
    assert.ok(question.answer >= 0 && question.answer < 4, question.id);
    assert.ok(question.explanation, question.id);
    assert.ok(question.choices.every(choice => typeof choice === 'string' && choice.length > 0), question.id);
  }
});

test('SPIクイズは問題バンクから重複なしの10問を抽選できる', () => {
  const order = createSpiQuestionOrder(() => 0.37);
  assert.equal(order.length, 10);
  assert.equal(new Set(order).size, 10);
  const round = order;
  assert.equal(round.length, 10);
  assert.equal(new Set(round).size, 10);
  assert.ok(round.every(index => index >= 0 && index < SPI_QUESTIONS.length));
});
