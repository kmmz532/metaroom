const pending = new Map();
let nextId = 0;

const send = (message) => self.postMessage(message);
const request = (method, args = {}, waitForResult = true) => {
  const id = waitForResult ? ++nextId : undefined;
  if (id !== undefined) {
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try { send({ type: 'call', id, method, args }); }
      catch (error) {
        pending.delete(id);
        reject(error);
      }
    });
  }
  try { send({ type: 'call', method, args }); }
  catch (error) { return Promise.reject(error); }
  return Promise.resolve();
};

let started = false;
let executeCode;
const uiCallbacks = new Map();
let activeUiCallbacks = 0;
const panelCallbackIds = new Map();
const pendingUiOperations = new Set();
const trackUiOperation = (promise) => {
  pendingUiOperations.add(promise);
  promise.then(
    () => pendingUiOperations.delete(promise),
    () => pendingUiOperations.delete(promise)
  );
  return promise;
};
const waitForUiOperations = async () => {
  let failure;
  while (pendingUiOperations.size) {
    const results = await Promise.allSettled([...pendingUiOperations]);
    failure ??= results.find((result) => result.status === 'rejected')?.reason;
  }
  if (failure) throw failure;
};
let nextUiCallback = 0;
let nextPanelId = 0;

self.onmessage = async ({ data }) => {
  if (data.type === 'start' && !started) {
    started = true;
    objectPrefix = String(data.runId || 'run') + '-';
    executeCode(data.code);
    return;
  }
  if (data.type === 'response') {
    const task = pending.get(data.id);
    if (!task) return;
    pending.delete(data.id);
    if (data.error) task.reject(new Error(data.error));
    else task.resolve(data.value);
  } else if (data.type === 'ui-event') {
    const callback = uiCallbacks.get(data.callbackId);
    if (callback) {
      activeUiCallbacks++;
      try { await callback(); }
      catch (error) { send({ type: 'log', level: 'error', text: String(error?.message || error) }); }
      finally {
        activeUiCallbacks--;
        if (activeUiCallbacks === 0) send({ type: 'ui-callbacks-idle' });
      }
    }
  } else if (data.type === 'command-error') {
    send({ type: 'log', level: 'error', text: data.error });
  }
};

const format = (value) => {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.stack || value.message;
  if (typeof value === 'undefined') return 'undefined';
  try { return JSON.stringify(value); } catch { return String(value); }
};
const consoleProxy = Object.fromEntries(['log', 'info', 'warn', 'error'].map((level) => [
  level, (...values) => send({ type: 'log', level, text: values.map(format).join(' ') })
]));
const avatar = {
  walk: (seconds = 1) => request('avatar.walk', { seconds }),
  strafe: (seconds = 1, direction = 'right') => request('avatar.strafe', { seconds, direction }),
  turn: (degrees = 90) => request('avatar.turn', { degrees }),
  position: () => request('avatar.position')
};
const input = { isKeyDown: key => request('input.isKeyDown', { key }) };
const ui = {
  panel: (options = {}) => {
    const id = objectPrefix + 'panel-' + (++nextPanelId);
    const callbackIds = new Set();
    panelCallbackIds.set(id, callbackIds);
    let queue = trackUiOperation(request('ui.create', { id, options }).catch((error) => {
      panelCallbackIds.delete(id);
      for (const callbackId of callbackIds) uiCallbacks.delete(callbackId);
      throw error;
    }));
    const enqueue = (method, args = {}) => {
      queue = trackUiOperation(queue.then(() => request(method, { id, ...args })));
      return queue;
    };
    return {
      text: value => enqueue('ui.add', { element: { type: 'text', text: String(value) } }),
      button: (label, callback) => {
        if (typeof callback !== 'function') throw new Error('ui.button needs a callback');
        const callbackId = 'callback-' + (++nextUiCallback);
        uiCallbacks.set(callbackId, callback);
        callbackIds.add(callbackId);
        return enqueue('ui.add', { element: { type: 'button', label: String(label), callbackId } });
      },
      clear: () => {
        for (const callbackId of callbackIds) uiCallbacks.delete(callbackId);
        callbackIds.clear();
        return enqueue('ui.clear');
      },
      remove: () => {
        for (const callbackId of callbackIds) uiCallbacks.delete(callbackId);
        callbackIds.clear();
        panelCallbackIds.delete(id);
        return enqueue('ui.remove').then((value) => {
          if (panelCallbackIds.size === 0 && activeUiCallbacks === 0) send({ type: 'ui-panels-idle' });
          return value;
        }, (error) => {
          if (panelCallbackIds.size === 0 && activeUiCallbacks === 0) send({ type: 'ui-panels-idle' });
          throw error;
        });
      }
    };
  }
};
const metaroom = {
  call: (plugin, method, ...args) => request('metaroom.call', { plugin, method, args }),
  plugins: {
    get: (plugin) => new Proxy({}, {
      get: (_target, method) => method === 'then' ? undefined
        : (...args) => metaroom.call(plugin, String(method), ...args)
    })
  }
};
let nextObjectId = 0;
let objectPrefix = '';
const createObject = (kind, options = {}) => {
  const id = objectPrefix + 'object-' + (++nextObjectId);
  // 生成は同期APIのまま裏で進めるが、失敗（上限・範囲外）は次の操作で
  // ちゃんとエラーとして返るようにする。握り潰すと原因が分からない。
  const created = request('objects.create', { id, kind, options });
  created.catch(() => {});
  const after = (method, args) => created.then(() => request(method, { id, ...args }));
  return {
    animate: (properties = {}, options = {}) => after('objects.animate', { properties, options }),
    stopAnimation: () => after('objects.stopAnimation', {}),
    physics: (options = {}) => after('objects.physics', { options }),
    applyForce: (force = {}) => after('objects.applyForce', { force }),
    applyImpulse: (impulse = {}) => after('objects.applyImpulse', { impulse }),
    clearForce: () => after('objects.clearForce', {}),
    velocity: value => after('objects.velocity', { value }),
    move: (position = {}) => after('objects.move', { position }),
    rotate: (degrees = 0) => after('objects.rotate', { degrees }),
    scale: (value = 1) => after('objects.scale', { value }),
    color: (value = 0x39d5ff) => after('objects.color', { value }),
    opacity: (value = 1) => after('objects.opacity', { value }),
    emissive: (value = 0x000000, intensity = 1) => after('objects.emissive', { value, intensity }),
    visible: (value = true) => after('objects.visible', { value }),
    remove: () => after('objects.remove', {})
  };
};
const objects = {
  box: (options) => createObject('box', options),
  sphere: (options) => createObject('sphere', options),
  cylinder: (options) => createObject('cylinder', options),
  cone: (options) => createObject('cone', options),
  torus: (options) => createObject('torus', options),
  clear: () => request('objects.clear', {}, false)
};

executeCode = async (source) => {
  try {
    const wait = (seconds = 1) => request('wait', { seconds });
    const execute = new Function('avatar', 'objects', 'wait', 'console', 'metaroom', 'input', 'ui', '"use strict"; return (async () => {\n' + String(source) + '\n})();\n//# sourceURL=metaroom-code-lab-user.js');
    await execute(avatar, objects, wait, consoleProxy, metaroom, input, ui);
    await waitForUiOperations();
    send({ type: 'complete', error: null });
  } catch (error) {
    send({ type: 'complete', error: { message: String(error?.message || error), stack: String(error?.stack || '') } });
  }
};
