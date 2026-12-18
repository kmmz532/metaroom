// Session-local memory of verified execution outcomes, never generated thoughts.
export function createMemory({ capacity = 64 } = {}) {
  const records = [];
  return {
    remember(scope, action, result) {
      records.push({ scope, action, result });
      if (records.length > capacity) records.shift();
    },
    recall(scope, { local = 6, previous = 4 } = {}) {
      const current = records.filter(r => r.scope === scope).slice(-local);
      const past = records.filter(r => r.scope !== scope).slice(-previous);
      return { current: current.map(({action,result}) => ({action,result})), previous: past.map(({action,result}) => ({action,result})) };
    },
    clear() { records.length = 0; }
  };
}
