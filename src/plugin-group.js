// PluginGroup is a distribution/management unit, not a runtime dependency.
// A group may share plugins with other groups; plugin dependencies remain declared
// by each plugin through requires / manifest.requires.plugins.
const ID = /^[a-z0-9][a-z0-9._-]*$/i;
const VERSION = /^\d+\.\d+\.\d+$/;
const ROLES = new Set(['required', 'optional', 'recommended']);
const GROUP_KEYS = new Set(['id', 'version', 'plugins']);
const MEMBER_KEYS = new Set(['id', 'role']);

export function checkPluginGroup(group) {
  const problems = [];
  if (!group || typeof group !== 'object' || Array.isArray(group))
    return { ok: false, problems: ['group-not-an-object'] };
  for (const key of Object.keys(group))
    if (!GROUP_KEYS.has(key)) problems.push('unknown-key:' + key);
  if (typeof group.id !== 'string' || !ID.test(group.id)) problems.push('invalid-id');
  if (typeof group.version !== 'string' || !VERSION.test(group.version)) problems.push('invalid-version');
  if (!Array.isArray(group.plugins)) {
    problems.push('invalid-plugins');
  } else {
    const seen = new Set();
    for (const member of group.plugins) {
      if (member && typeof member === 'object' && !Array.isArray(member))
        for (const key of Object.keys(member))
          if (!MEMBER_KEYS.has(key)) problems.push('unknown-member-key:' + key);
      const id = typeof member === 'string' ? member : member?.id;
      const role = typeof member === 'string' ? 'required' : member?.role ?? 'required';
      if (typeof id !== 'string' || !ID.test(id)) {
        problems.push('invalid-plugin-id');
        continue;
      }
      if (seen.has(id)) problems.push('duplicate-plugin:' + id);
      seen.add(id);
      if (!ROLES.has(role)) problems.push('invalid-plugin-role:' + id);
    }
  }
  return { ok: problems.length === 0, problems };
}

function pluginMap(available, problems) {
  if (available instanceof Map) return new Map(available);
  if (!Array.isArray(available)) throw new TypeError('availablePlugins must be an array or Map');
  const map = new Map();
  for (const plugin of available) {
    if (!plugin?.id) { problems.push('invalid-available-plugin'); continue; }
    if (map.has(plugin.id)) { problems.push('duplicate-available-plugin:' + plugin.id); continue; }
    map.set(plugin.id, plugin);
  }
  return map;
}

// exclude: 組み込まないメンバーの id（必須のメンバーも外せる）
// config: { id: { enabled: false } } と書いたメンバーも、exclude と同じ扱いにする（loadPlugins の config と同じ形）
export function resolvePluginGroup(group, availablePlugins, {
  installedPluginIds = [],
  includeOptional = [],
  includeRecommended = [],
  exclude = [],
  config = {}
} = {}) {
  const checked = checkPluginGroup(group);
  if (!checked.ok) return { ok: false, problems: checked.problems, plugins: [], skipped: [] };

  const availableProblems = [];
  const available = pluginMap(availablePlugins, availableProblems);
  const installed = new Set(installedPluginIds);
  const memberIds = group.plugins.map(member => typeof member === 'string' ? member : member.id);
  const excluded = new Set([...exclude, ...memberIds.filter(id => config[id]?.enabled === false)]);
  const selected = new Set(group.plugins.filter(member => {
    if (excluded.has(typeof member === 'string' ? member : member.id)) return false;
    const role = typeof member === 'string' ? 'required' : member.role ?? 'required';
    return role === 'required' ||
      (role === 'optional' && includeOptional.includes(member.id)) ||
      (role === 'recommended' && includeRecommended.includes(member.id));
  }).map(member => typeof member === 'string' ? member : member.id));
  const skipped = group.plugins
    .filter(member => !selected.has(typeof member === 'string' ? member : member.id))
    .map(member => typeof member === 'string' ? member : member.id);
  const ordered = [];
  const includedOrder = [];
  const visited = new Set();
  const visiting = [];
  const problems = [...availableProblems, ...exclude.filter(id => !memberIds.includes(id)).map(id => 'unknown-exclude:' + id)];

  const visit = id => {
    if (visited.has(id)) return;
    if (installed.has(id)) {
      visited.add(id);
      includedOrder.push(id);
      return;
    }
    const cycleAt = visiting.indexOf(id);
    if (cycleAt >= 0) {
      const cycle = [...visiting.slice(cycleAt), id].join(' -> ');
      if (!problems.includes('dependency-cycle:' + cycle)) problems.push('dependency-cycle:' + cycle);
      return;
    }
    if (excluded.has(id)) {
      problems.push('excluded-dependency:' + visiting.at(-1) + ' -> ' + id);
      return;
    }
    const plugin = available.get(id);
    if (!plugin) {
      const problem = 'missing-plugin:' + id;
      if (!problems.includes(problem)) problems.push(problem);
      return;
    }
    visiting.push(id);
    const declaredRequires = plugin.requires ?? [];
    const manifestRequires = plugin.manifest?.requires?.plugins ?? [];
    if (!Array.isArray(declaredRequires) || !Array.isArray(manifestRequires) ||
        [...declaredRequires, ...manifestRequires].some(dependency => typeof dependency !== 'string')) {
      problems.push('invalid-dependencies:' + id);
    } else {
      for (const dependency of new Set([...declaredRequires, ...manifestRequires])) visit(dependency);
    }
    visiting.pop();
    if (!visited.has(id)) {
      visited.add(id);
      includedOrder.push(id);
      ordered.push(plugin);
    }
  };

  for (const id of selected) visit(id);
  return {
    ok: problems.length === 0,
    problems,
    plugins: problems.length ? [] : ordered,
    pluginIds: problems.length ? [] : ordered.map(plugin => plugin.id),
    allPluginIds: problems.length ? [] : includedOrder,
    skipped
  };
}

const managers = new WeakMap();

export function createPluginGroupManager(host) {
  if (!host || typeof host.use !== 'function' || typeof host.unload !== 'function' || !host.plugins)
    throw new TypeError('A compatible Plugin Host is required');
  if (managers.has(host)) return managers.get(host);

  const groups = new Map();
  const installing = new Set();
  const owners = new Map();

  const releasePlugin = id => {
    const owner = owners.get(id);
    if (!owner || owner.references > 0) return false;
    if (!owner.managed) {
      owners.delete(id);
      return false;
    }
    try {
      const unloaded = host.unload(id);
      if (unloaded) owners.delete(id);
      else owners.delete(id);
      return unloaded;
    } catch {
      // A plugin installed outside this manager may now depend on it. Keep it
      // available rather than breaking that plugin during group removal.
      owner.managed = false;
      owners.delete(id);
      return false;
    }
  };

  const manager = {
    list: () => [...groups.values()].map(group => ({
      id: group.id,
      version: group.version,
      plugins: [...group.pluginIds]
    })),
    has: id => groups.has(id),
    async install(group, availablePlugins, options = {}) {
      if (groups.has(group?.id) || installing.has(group?.id))
        throw new Error('plugin-group-already-installed:' + group.id);
      if (installing.size) throw new Error('plugin-group-install-in-progress');
      installing.add(group?.id);
      try {
        return await (async () => {
        const resolved = resolvePluginGroup(group, availablePlugins, {
          ...options,
          installedPluginIds: host.plugins.keys()
        });
        if (!resolved.ok) {
          const error = new Error('PluginGroup cannot be installed: ' + resolved.problems.join(', '));
          error.problems = resolved.problems;
          throw error;
        }
  
        const allIds = resolved.allPluginIds;
        const newlyManaged = [];
  
        for (const id of allIds) {
          let owner = owners.get(id);
          if (!owner) {
            owner = { references: 0, managed: !host.plugins.has(id) };
            owners.set(id, owner);
          }
          owner.references++;
        }
  
        try {
          for (const plugin of resolved.plugins) {
            if (!host.plugins.has(plugin.id)) {
              host.use(plugin);
              newlyManaged.push(plugin.id);
            }
          }
          await host.ready();
        } catch (error) {
          for (const id of allIds) {
            const owner = owners.get(id);
            if (owner) owner.references = Math.max(0, owner.references - 1);
          }
          for (const id of [...allIds].reverse()) releasePlugin(id);
          throw error;
        }
  
        const record = { id: group.id, version: group.version, pluginIds: allIds };
        groups.set(group.id, record);
        return {
          id: record.id,
          version: record.version,
          installed: newlyManaged,
          reused: allIds.filter(id => !newlyManaged.includes(id)),
          skipped: resolved.skipped
        };
        })();
      } finally {
        installing.delete(group?.id);
      }
    },
    uninstall(id) {
      const group = groups.get(id);
      if (!group) return false;
      groups.delete(id);
      const retained = [];
      for (const pluginId of [...group.pluginIds].reverse()) {
        const owner = owners.get(pluginId);
        if (!owner) continue;
        owner.references = Math.max(0, owner.references - 1);
        if (owner.references === 0 && !releasePlugin(pluginId) && host.plugins.has(pluginId))
          retained.push(pluginId);
      }
      return { id, unloaded: [...group.pluginIds].reverse().filter(pluginId => !host.plugins.has(pluginId)), retained };
    }
  };
  managers.set(host, manager);
  return manager;
}
