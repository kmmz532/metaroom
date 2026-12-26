import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, appendFileSync } from 'node:fs';
import { dirname, posix } from 'node:path';
import { publicTarget } from './public-exports.mjs';

const tests = ['test', 'sample/test', 'extrapack/test'].flatMap(dir => readdirSync(dir).filter(name => name.endsWith('.test.mjs')).sort().map(name => dir + '/' + name));
const groups = {
  garden: tests.filter(p => /garden/i.test(p)),
  hotel: tests.filter(p => /night.hotel|nighthotel/i.test(p)),
  core: tests.filter(p => !/garden|night.hotel|nighthotel/i.test(p))
};
const tracked = execFileSync('git', ['ls-files', '-z', '--recurse-submodules'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const common = tracked.filter(p => !/^(src|sample|test|docs|extrapack)\//.test(p) && !/\.md$/.test(p));
function fingerprint(files) {
  const visited = new Set(common);
  let uncertain = false;
  function visit(file) {
    if (visited.has(file)) return;
    visited.add(file);
    const source = readFileSync(file, 'utf8');
    if (/\b(?:import|require)\s*\(\s*[^'"]/.test(source) || /import\.meta\.glob|\b(?:readFileSync|readFile|readdirSync)\s*\(/.test(source)) uncertain = true;
    for (const [, spec] of source.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)['"]([^'"]+)['"]/g)) {
      let target;
      if (spec.startsWith('.')) target = posix.normalize(posix.join(dirname(file), spec));
      else if (/^metaroom(\/|$)/.test(spec)) target = publicTarget(spec)?.slice(2) ?? spec;
      else continue;
      const resolved = [target, target + '.js', target + '.mjs', target + '/index.js'].find(p => /\.(?:m?js)$/.test(p) && existsSync(p));
      if (resolved) visit(resolved);
      else uncertain = true;
    }
  }
  for (const file of files) visit(file);
  const inputs = uncertain ? tracked.filter(p => !/^(docs\/)|\.md$/.test(p)) : [...visited];
  const hash = createHash('sha256');
  hash.update(JSON.stringify([process.version, process.platform, process.arch, files]));
  for (const file of inputs.sort()) {
    hash.update(JSON.stringify(file));
    hash.update(existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest() : 'missing');
  }
  return hash.digest('hex');
}
const group = process.argv[2];
if (group === 'keys') {
  for (const [name, files] of Object.entries(groups)) {
    const line = name + '=' + fingerprint(files) + '\n';
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line);
    else process.stdout.write(line);
  }
} else {
  if (!Object.hasOwn(groups, group)) throw new Error('Unknown test group: ' + group);
  const files = groups[group];
  if (files.length) {
    const result = spawnSync(process.execPath, ['--import', './scripts/test-modules.mjs', '--test', '--test-reporter=./scripts/failure-only-reporter.mjs', ...files], { stdio: 'inherit' });
    process.exitCode = result.status ?? 1;
  }
}
