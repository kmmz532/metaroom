import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const blocks = (language) => [...read('docs/getting-started.md').matchAll(new RegExp(`\`\`\`${language}\\n([\\s\\S]*?)\`\`\``, 'g'))].map(([, code]) => code);

test('入門文書の手順どおりに追加すると、完成した例と一致する', () => {
  assert.equal(blocks('html')[0], read('examples/first-room/index.html'));
  const [base, ...steps] = blocks('js');
  const types = steps.filter((code) => !code.startsWith('      ')).join('');
  const placed = steps.filter((code) => code.startsWith('      ')).join('\n');
  const built = base.replace('  // 物の種類\n', (mark) => mark + types).replace('      // 置く物\n', (mark) => mark + placed);
  assert.equal(built, read('examples/first-room/room.js'));
});
