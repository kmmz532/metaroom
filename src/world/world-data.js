// State, actions and events must contain data, not scene objects or callbacks.
// The limits apply to this local proof; wire/snapshot quotas are separate.
export function immutableData(value, budget = { left: 10000, chars: 1000000 }, depth = 0) {
  if (--budget.left < 0 || depth > (budget.maxDepth ?? 32)) throw new Error('World data exceeds limits');
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'string' && value.length <= 65536) {
    budget.chars -= value.length;
    if (budget.chars < 0) throw new Error('World data exceeds limits');
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return Object.is(value, -0) ? 0 : value;
  if (Array.isArray(value)) {
    if (value.length > budget.left) throw new Error('World data exceeds limits');
    if (Reflect.ownKeys(value).length !== value.length + 1) throw new Error('World data must be JSON-compatible');
    const items = [];
    for (let index = 0; index < value.length; index++) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value'))
        throw new Error('World data must be JSON-compatible');
      items.push(immutableData(descriptor.value, budget, depth + 1));
    }
    return Object.freeze(items);
  }
  if (value && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    const keys = Reflect.ownKeys(value);
    if (keys.length > budget.left) throw new Error('World data exceeds limits');
    return Object.freeze(Object.fromEntries(keys.map(key => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (typeof key !== 'string' || !descriptor?.enumerable || !Object.hasOwn(descriptor, 'value'))
        throw new Error('World data must be JSON-compatible');
      budget.chars -= key.length;
      if (budget.chars < 0) throw new Error('World data exceeds limits');
      return [key, immutableData(descriptor.value, budget, depth + 1)];
    })));
  }
  throw new Error('World data must be JSON-compatible');
}

// data が、検証を済ませた写し known と同じ内容か。同じなら、data をもう一度検証しなくてよい。
// 毎刻み、読まれた物ごとに呼ぶため、キーの配列を作らずに比べる
export function sameData(known, data) {
  if (known === data) return true;
  if (!known || !data || typeof known !== 'object' || typeof data !== 'object') return false;
  if (Object.getPrototypeOf(known) !== Object.getPrototypeOf(data)) return false;
  if (Array.isArray(data)) {
    if (known.length !== data.length) return false;
    for (let i = 0; i < data.length; i++) if (known[i] !== data[i] && !sameData(known[i], data[i])) return false;
    return true;
  }
  let extra = 0;
  for (const key in data) {
    const value = data[key];
    if (value === undefined || (known[key] !== value && !sameData(known[key], value))) return false;
    extra++;
  }
  for (const _ in known) extra--;
  return extra === 0;
}

export const validId = value => typeof value === 'string' && value.length > 0 && value.length <= 256;
