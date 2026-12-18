import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeDecisionHistory } from '../plugins/ai-companion/decision-trace.js';

test('summary keeps input facts, selections, retries and outcomes without repeating prompts', () => {
  const trace = [{
    id: 25, model: 'onnx-community/Qwen3-0.6B-ONNX', mode: 'free', status: 'LLM: hide-15', durationMs: 1989,
    messages: [{ role: 'system', content: 'Long system prompt '.repeat(300) }, { role: 'user', content: JSON.stringify({
      perception: { room: 7, danger: true, stamina: 100, shelters: [{ id: 15, distance: 45.7 }, { id: 32, distance: 2.6 }] },
      allowedActions: ['hide-15', 'hide-32']
    }) }],
    attempts: [
      { raw: '', parsed: null, reason: 'reasoning-incomplete' },
      { raw: 'Moving to shelter 15.', parsed: 'hide-15', retry: true, interpretation: { format: 'mention', shelterDistance: 45.7, nearestShelterDistance: 2.6 } }
    ],
    executionEvents: [{ status: 'rule-target-retained', target: 32 }]
  }];
  const original = JSON.stringify(trace);
  const summary = summarizeDecisionHistory(trace);
  for (const expected of ['#25', '2.0s', 'room 7', 'stamina 100', '15:45.7m', 'hide-15, hide-32', 'reasoning-incomplete', 'retry: Moving to shelter 15.', 'hide-15 [mention]', 'nearest 2.6m', 'rule-target-retained (32)']) assert.ok(summary.includes(expected), expected);
  assert.ok(!summary.includes('Long system prompt'));
  assert.ok(summary.length < original.length / 2);
  assert.equal(JSON.stringify(trace), original);
});

test('summary handles pending and legacy entries, bounds raw text and distinguishes ambiguity', () => {
  const summary = summarizeDecisionHistory([
    { id: 1, status: 'pending' },
    { id: 2, status: 'invalid (action-format): repeated output', attempts: [{ raw: 'a'.repeat(1000), parsed: null }] },
    { id: 3, status: 'invalid (ambiguous-action): Search or follow.', attempts: [{ raw: 'Search or follow.', interpretation: { candidates: ['search', 'follow'], rejection: 'ambiguous-action', format: 'mention' } }] }
  ]);
  assert.ok(summary.includes('#1 · pending'));
  assert.ok(summary.includes('…'));
  assert.ok(summary.includes('search / follow [mention] [ambiguous-action]'));
  assert.ok(!summary.includes('repeated output'));
  assert.ok(summary.length < 500);
});
