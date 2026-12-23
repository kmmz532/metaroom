const pending = new Map();
let nextId = 0;

const send = (message) => self.postMessage(message);
const request = (method, args = {}, waitForResult = true) => {
  const id = waitForResult ? ++nextId : undefined;
  if (id !== undefined) {
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      send({ type: 'call', id, method, args });
    });
  }
  send({ type: 'call', method, args });
  return Promise.resolve();
};

let started = false;
let executeCode;

self.onmessage = ({ data }) => {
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
let nextObjectId = 0;
let objectPrefix = '';
const createObject = (kind, options = {}) => {
  const id = objectPrefix + 'object-' + (++nextObjectId);
  request('objects.create', { id, kind, options }, false);
  return {
    move: (position = {}) => request('objects.move', { id, position }),
    rotate: (degrees = 0) => request('objects.rotate', { id, degrees }),
    scale: (value = 1) => request('objects.scale', { id, value }),
    remove: () => request('objects.remove', { id })
  };
};
const objects = {
  box: (options) => createObject('box', options),
  sphere: (options) => createObject('sphere', options),
  clear: () => request('objects.clear', {}, false)
};

executeCode = async (source) => {
  try {
    const execute = new Function('avatar', 'objects', 'console', '"use strict"; return (async () => {\\n' + String(source) + '\\n})();');
    await execute(avatar, objects, consoleProxy);
    send({ type: 'complete', error: null });
  } catch (error) {
    send({ type: 'complete', error: { message: String(error?.message || error), stack: String(error?.stack || '') } });
  }
};
