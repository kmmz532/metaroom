import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { API_STABILITY, apiStability } from '../src/api-stability.js';

function exportedNames(path) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const names = [];
  for (const match of source.matchAll(/export (?:\* as (\w+)|\{([^}]+)\})/g)) {
    if (match[1]) names.push(match[1]);
    else {
      for (const part of match[2].split(',')) {
        const name = part.trim().split(/\s+as\s+/).pop()?.trim();
        if (name) names.push(name);
      }
    }
  }
  return names;
}

test('入口から出る名前はすべて安定性が分類されている', () => {
  const names = [...exportedNames('../src/index.js'), ...exportedNames('../src/bundle.js')];
  assert.ok(names.length > 90);
  for (const name of names) {
    assert.ok(
      ['stable', 'experimental'].includes(API_STABILITY[name]),
      `${name} が未分類。src/api-stability.js に区分を書くこと`
    );
  }
});

test('分類表に実在しない名前が残っていない', () => {
  const names = new Set([...exportedNames('../src/index.js'), ...exportedNames('../src/bundle.js')]);
  for (const name of Object.keys(API_STABILITY)) {
    assert.ok(names.has(name), `${name} は入口に無いのに分類表に残っている`);
  }
});

test('入口に無い名前は internal として返る', () => {
  assert.equal(apiStability('createMetaroom'), 'stable');
  assert.equal(apiStability('createHologram'), 'experimental');
  assert.equal(apiStability('someInternalThing'), 'internal');
  assert.ok(Object.isFrozen(API_STABILITY));
});
