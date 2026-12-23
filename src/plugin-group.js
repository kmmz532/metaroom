// PluginGroup is a distribution/management unit, not a runtime dependency.
// A group may share plugins with other groups; plugin dependencies remain declared
// by each plugin through requires / manifest.requires.plugins.
const ID = /^[a-z0-9][a-z0-9._-]*$/i;
const VERSION = /^\d+\.\d+\.\d+$/;
const ROLES = new Set(['required', 'optional', 'recommended']);

export function checkPluginGroup(group) {
  const problems = [];
  if (!group || typeof group !== 'object' || Array.isArray(group))
    return { ok: false, problems: ['group-not-an-object'] };
  if (typeof group.id !== 'string' || !ID.test(group.id)) problems.push('invalid-id');
  if (typeof group.version !== 'string' || !VERSION.test(group.version)) problems.push('invalid-version');
  if (!Array.isArray(group.plugins)) {
    problems.push('invalid-plugins');
  } else {
    const seen = new Set();
    for (const member of group.plugins) {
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

function pluginMap(available) {
  if (available instanceof Map) return new Map(available);
  if (!Array.isArray(available)) throw new TypeError('availablePlugins must be an array or Map');
  return new Map(available.filter(plugin => plugin?.id).map(plugin => [plugin.id, plugin]));
}

export function resolvePluginGroup(group, availablePlugins, {
  installedPluginIds = [],
  includeOptional = [],
  includeRecommended = []
} = {}) {
  const checked = checkPluginGroup(group);
  if (!checked.ok) return { ok: false, problems: checked.problems, plugins: [], skipped: [] };

  const available = pluginMap(availablePlugins);
  const installed = new Set(installedPluginIds);
  const selected = new Set(group.plugins.filter(member => {
    const role = typeof member === 'string' ? 'required' : member.role ?? 'required';
    return role === 'required' ||
      (role === 'optional' && includeOptional.includes(member.id)) ||
      (role === 'recommended' && includeRecommended.includes(member.id));
  }).map(member => typeof member === 'string' ? member : member.id));
  const skipped = group.plugins
    .filter(member => !selected.has(typeof member === 'string' ? member : member.id))
    .map(member => typeof member === 'string' ? member : member.id);
  const ordered = [];
  const visited = new Set();
  const visiting = [];
  const problems = [];

  const visit = id => {
    if (installed.has(id) || visited.has(id)) return;
    const cycleAt = visiting.indexOf(id);
    if (cycleAt >= 0) {
      const cycle = [...visiting.slice(cycleAt), id].join(' -> ');
      if (!problems.includes('dependency-cycle:' + cycle)) problems.push('dependency-cycle:' + cycle);
      return;
    }
    const plugin = available.get(id);
    if (!plugin) {
      const problem = 'missing-plugin:' + id;
      if (!problems.includes(problem)) problems.push(problem);
      return;
    }
    visiting.push(id);
    const manifestRequires = plugin.manifest?.requires?.plugins ?? [];
    const requires = [...new Set([...(plugin.requires ?? []), ...manifestRequires])];
    if (!Array.isArray(requires) || requires.some(dependency => typeof dependency !== 'string')) {
      problems.push('invalid-dependencies:' + id);
    } else {
      for (const dependency of requires) visit(dependency);
    }
    visiting.pop();
    if (!visited.has(id)) {
      visited.add(id);
      ordered.push(plugin);
    }
  };

  for (const id of selected) visit(id);
  return {
    ok: problems.length === 0,
    problems,
    plugins: problems.length ? [] : ordered,
    pluginIds: problems.length ? [] : ordered.map(plugin => plugin.id),
    skipped
  };
}

export function createPluginGroupManager(host) {
  if (!host || typeof host.use !== 'function' || typeof host.unload !== 'function' || !host.plugins)
    throw new TypeError('A compatible Plugin Host is required');

  const groups = new Map();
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

  return {
    list: () => [...groups.values()].map(group => ({
      id: group.id,
      version: group.version,
      plugins: [...group.pluginIds]
    })),
    has: id => groups.has(id),
    async install(group, availablePlugins, options = {}) {
      if (groups.has(group?.id)) throw new Error('plugin-group-already-installed:' + group.id);
      const resolved = resolvePluginGroup(group, availablePlugins, {
        ...options,
        installedPluginIds: host.plugins.keys()
      });
      if (!resolved.ok) {
        const error = new Error('PluginGroup cannot be installed: ' + resolved.problems.join(', '));
        error.problems = resolved.problems;
        throw error;
      }

      const pluginIds = group.plugins
        .filter(member => {
          const role = typeof member === 'string' ? 'required' : member.role ?? 'required';
          return role === 'required' ||
            (role === 'optional' && (options.includeOptional ?? []).includes(member.id)) ||
            (role === 'recommended' && (options.includeRecommended ?? []).includes(member.id));
        })
        .map(member => typeof member === 'string' ? member : member.id);
      const allIds = [...new Set([...resolved.pluginIds, ...pluginIds])];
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
      return { id, unloaded: group.pluginIds.filter(pluginId => !host.plugins.has(pluginId)), retained };
    }
  };
}
