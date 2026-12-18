import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, posix } from 'node:path';

const tests = readdirSync('test').filter(name => name.endsWith('.test.mjs')).map(name => 'test/' + name);
const base = process.argv[2];
let selected = tests;
function affected() {
  if (!base || !/^[a-f0-9]{40}$/.test(base)) return tests;
  const changed = execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', base, 'HEAD'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  if (changed.some(p => !/^(src|sample|test|docs)\//.test(p) && !/\.md$/.test(p))) return tests;
  const relevant = changed.filter(p => /^(src|sample|test)\//.test(p));
  if (!relevant.length) return [];
  if (relevant.some(p => !existsSync(p) || !/\.(?:m?js)$/.test(p))) return tests;
  const seen = new Set();
  let uncertain = false;
  function dependencies(file, visited) {
    if (visited.has(file)) return;
    visited.add(file);
    seen.add(file);
    const source = readFileSync(file, 'utf8');
    if (/\b(?:import|require)\s*\(\s*[^'"]/.test(source) || /import\.meta\.glob|\b(?:readFileSync|readFile|readdirSync)\s*\(/.test(source)) uncertain = true;
    const imports = /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;
    for (const [, spec] of source.matchAll(imports)) {
      let target;
      if (spec.startsWith('.')) target = posix.normalize(posix.join(dirname(file), spec));
      else if (spec === 'metaroom') target = 'src/index.js';
      else if (spec.startsWith('metaroom/')) target = 'src/' + spec.slice(9);
      else continue;
      const resolved = [target, target + '.js', target + '.mjs', target + '/index.js'].find(p => /\.(?:m?js)$/.test(p) && existsSync(p));
      if (resolved) dependencies(resolved, visited);
      else uncertain = true;
    }
  }
  const matches = tests.filter(file => {
    uncertain = false;
    const visited = new Set();
    dependencies(file, visited);
    return uncertain || relevant.some(p => visited.has(p));
  });
  if (relevant.some(p => !seen.has(p))) return tests;
  return matches;
}
try { selected = affected(); } catch (error) { console.warn('Affected test selection failed; running all tests:', error.message); }
console.log('Selected ' + selected.length + '/' + tests.length + ' test files');
if (selected.length) {
  const result = spawnSync(process.execPath, ['--test', ...selected], { stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
}
