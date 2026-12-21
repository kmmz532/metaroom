// Minimal package manifest check (V2-09). A manifest declares what a World or
// Plugin package needs before any of its code runs: its own id/version, the
// Platform API version range it works with, and plugin ids it requires.
// Unknown or malformed versions are problems, never silent success.
export const PLATFORM_API_VERSION = '2.0.0';

function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
  return match ? match.slice(1).map(Number) : null;
}
function compare(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}
// Supports exact, ^x.y.z (same major, at least), and >=, >, <=, < comparators
// combined with spaces (all must hold).
export function satisfiesApiRange(version, range) {
  const actual = parseVersion(version);
  if (!actual || typeof range !== 'string' || !range.trim()) return false;
  return range.trim().split(/\s+/).every(part => {
    const match = /^(\^|>=|<=|>|<)?(\d+\.\d+\.\d+)$/.exec(part);
    if (!match) return false;
    const target = parseVersion(match[2]);
    const order = compare(actual, target);
    switch (match[1]) {
      case '^': return actual[0] === target[0] && order >= 0;
      case '>=': return order >= 0;
      case '>': return order > 0;
      case '<=': return order <= 0;
      case '<': return order < 0;
      default: return order === 0;
    }
  });
}

export function checkManifest(manifest, { apiVersion = PLATFORM_API_VERSION, pluginIds = [] } = {}) {
  const problems = [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest))
    return { ok: false, problems: ['manifest-not-an-object'] };
  if (typeof manifest.id !== 'string' || !/^[a-z0-9][a-z0-9._-]*$/i.test(manifest.id))
    problems.push('invalid-id');
  if (!parseVersion(manifest.version)) problems.push('invalid-version');
  const requires = manifest.requires ?? {};
  if (typeof requires !== 'object' || Array.isArray(requires)) {
    problems.push('invalid-requires');
  } else {
    if (requires.metaroomApi !== undefined && !satisfiesApiRange(apiVersion, requires.metaroomApi))
      problems.push('api-version-mismatch');
    if (requires.plugins !== undefined) {
      if (!Array.isArray(requires.plugins) || requires.plugins.some(id => typeof id !== 'string'))
        problems.push('invalid-required-plugins');
      else for (const id of requires.plugins)
        if (!pluginIds.includes(id)) problems.push('missing-plugin:' + id);
    }
  }
  return { ok: problems.length === 0, problems };
}
