// window と document に登録されたままのイベントの数
export function countListeners(targets = [window, document]) {
  const entries = new Set();
  for (const target of targets) {
    const { addEventListener, removeEventListener } = target;
    const find = (type, fn, capture) => [...entries].find((e) => e.target === target && e.type === type && e.fn === fn && e.capture === capture);
    const captureOf = (options) => Boolean(typeof options === 'object' ? options?.capture : options);
    target.addEventListener = function (type, fn, options) {
      addEventListener.call(target, type, fn, options);
      if (!fn || options?.signal?.aborted || find(type, fn, captureOf(options))) return;
      const entry = { target, type, fn, capture: captureOf(options) };
      entries.add(entry);
      options?.signal?.addEventListener('abort', () => entries.delete(entry), { once: true });
      if (options?.once) addEventListener.call(target, type, () => entries.delete(entry), { once: true });
    };
    target.removeEventListener = function (type, fn, options) {
      removeEventListener.call(target, type, fn, options);
      entries.delete(find(type, fn, captureOf(options)));
    };
  }
  return () => entries.size;
}

// 止めていない setInterval の数
export function countTimers() {
  const active = new Set();
  const { setInterval, clearInterval } = window;
  window.setInterval = (...args) => {
    const id = setInterval(...args);
    active.add(id);
    return id;
  };
  window.clearInterval = (id) => {
    clearInterval(id);
    active.delete(id);
  };
  return () => active.size;
}
