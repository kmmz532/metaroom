import * as THREE from 'three';
import { createHologram } from 'metaroom/plugins/hologram/index.js';

const SAMPLE = `// アバターを前に進めて、箱を置いてみよう
await avatar.walk(2);
const box = objects.box({ x: 0, y: 0.5, z: -2, color: 0x39d5ff });
await avatar.turn(90);
await avatar.walk(1);
box.move({ x: 1, y: 0, z: 0 });
`;

const clampNumber = (value, min, max, label) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(label + ' is out of range');
  return n;
};

export function createCodeLabRuntime({ THREE: three = THREE, group, player, hooks, invalidate = () => {} }) {
  let running = false;
  let cancelled = false;
  let activeWorker = null;
  let workerResolve = null;
  let workerTimeout = null;
  let workerRunId = 0;
  const workerObjects = new Map();
  let move = { forward: 0, right: 0 };
  let moveRemaining = 0;
  let moveResolve = null;
  let moveReject = null;
  const objects = new Set();
  const offMove = hooks?.filter?.('input:move', (input) => running && moveRemaining > 0
    ? { forward: input.forward + move.forward, right: input.right + move.right }
    : input, { priority: -100 });
  const offTick = hooks?.on?.('simulation:tick', (dt) => {
    if (!running || moveRemaining <= 0) return;
    const elapsed = Math.min(dt, 0.1);
    moveRemaining = moveRemaining <= elapsed + 1e-9 ? 0 : moveRemaining - elapsed;
    if (moveRemaining === 0) {
      move = { forward: 0, right: 0 };
      const resolve = moveResolve;
      moveResolve = null;
      moveReject = null;
      resolve?.();
    }
  });

  const wait = (seconds) => new Promise((resolve, reject) => {
    if (!running || cancelled) return reject(new Error('Execution stopped'));
    moveRemaining = clampNumber(seconds, 0.01, 30, 'duration');
    moveResolve = resolve;
    moveReject = reject;
  });
  const avatar = {
    walk: async (seconds = 1) => { move = { forward: 1, right: 0 }; await wait(seconds); },
    strafe: async (seconds = 1, direction = 'right') => {
      if (!['left', 'right'].includes(direction)) throw new Error('direction must be left or right');
      move = { forward: 0, right: direction === 'right' ? 1 : -1 };
      await wait(seconds);
    },
    turn: async (degrees = 90) => {
      if (!running || cancelled) throw new Error('Execution stopped');
      const angle = clampNumber(degrees, -3600, 3600, 'degrees') * Math.PI / 180;
      player.group.rotation.y -= angle;
      invalidate();
      await Promise.resolve();
    },
    position: () => player.group.position.toArray()
  };
  const createPrimitive = (kind, options = {}) => {
    if (!running || cancelled) throw new Error('Execution stopped');
    if (objects.size >= 100) throw new Error('Code Lab object limit reached (100)');
    const x = clampNumber(options.x ?? 0, -5, 5, 'x');
    const y = clampNumber(options.y ?? 0.5, 0.05, 5, 'y');
    const z = clampNumber(options.z ?? -2, -8, 2, 'z');
    const color = Number.isInteger(options.color) ? options.color : 0x39d5ff;
    const geometry = kind === 'sphere'
      ? new three.SphereGeometry(0.35, 20, 14)
      : new three.BoxGeometry(0.65, 0.65, 0.65);
    const mesh = new three.Mesh(geometry, new three.MeshStandardMaterial({
      color, roughness: 0.48, metalness: 0.12
    }));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    objects.add(mesh);
    const handle = {
      move: (p = {}) => mesh.position.add(new three.Vector3(
        clampNumber(p.x ?? 0, -10, 10, 'x'),
        clampNumber(p.y ?? 0, -10, 10, 'y'),
        clampNumber(p.z ?? 0, -10, 10, 'z')
      )),
      rotate: (degrees = 0) => { mesh.rotation.y += clampNumber(degrees, -3600, 3600, 'degrees') * Math.PI / 180; },
      scale: (value = 1) => {
        const s = clampNumber(value, 0.1, 5, 'scale');
        mesh.scale.setScalar(s);
      },
      remove: () => {
        group.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        objects.delete(mesh);
      }
    };
    invalidate();
    return handle;
  };
  const finishWorker = (error) => {
    const worker = activeWorker;
    activeWorker = null;
    if (workerTimeout !== null) clearTimeout(workerTimeout);
    workerTimeout = null;
    worker?.terminate();
    running = false;
    move = { forward: 0, right: 0 };
    moveRemaining = 0;
    moveResolve?.();
    moveResolve = null;
    moveReject = null;
    invalidate();
    const resolve = workerResolve;
    workerResolve = null;
    resolve?.(error || null);
  };
  const runInWorker = (code, onLog) => new Promise((resolve) => {
    running = true;
    cancelled = false;
    try {
      const worker = new Worker(new URL('./code-lab.worker.js', import.meta.url), { type: 'module' });
      activeWorker = worker;
      workerResolve = resolve;
      workerTimeout = setTimeout(() => finishWorker(new Error('Execution timed out after 60 seconds')), 60_000);
      const dispatch = async (method, args) => {
        switch (method) {
          case 'avatar.walk': return avatar.walk(args.seconds);
          case 'avatar.strafe': return avatar.strafe(args.seconds, args.direction);
          case 'avatar.turn': return avatar.turn(args.degrees);
          case 'avatar.position': return avatar.position();
          case 'objects.create': {
            const handle = createPrimitive(args.kind, args.options);
            workerObjects.set(args.id, handle);
            return true;
          }
          case 'objects.move': return workerObjects.get(args.id)?.move(args.position);
          case 'objects.rotate': return workerObjects.get(args.id)?.rotate(args.degrees);
          case 'objects.scale': return workerObjects.get(args.id)?.scale(args.value);
          case 'objects.remove': {
            const handle = workerObjects.get(args.id);
            handle?.remove();
            workerObjects.delete(args.id);
            return true;
          }
          case 'objects.clear':
            for (const handle of workerObjects.values()) handle.remove();
            workerObjects.clear();
            return true;
          default: throw new Error('Unknown Code Lab command: ' + method);
        }
      };
      worker.onmessage = ({ data }) => {
        if (activeWorker !== worker) return;
        if (data.type === 'log') {
          onLog({ level: data.level, text: data.text });
        } else if (data.type === 'call') {
          Promise.resolve().then(() => dispatch(data.method, data.args || {})).then((value) => {
            if (data.id !== undefined) worker.postMessage({ type: 'response', id: data.id, value });
          }).catch((error) => {
            if (data.id !== undefined) worker.postMessage({ type: 'response', id: data.id, error: String(error?.message || error) });
            else worker.postMessage({ type: 'command-error', error: String(error?.message || error) });
          });
        } else if (data.type === 'complete') {
          const error = data.error ? Object.assign(new Error(data.error.message), { stack: data.error.stack }) : null;
          finishWorker(error);
        }
      };
      worker.onerror = (event) => finishWorker(new Error(event.message || 'Code Lab worker failed'));
      worker.postMessage({ type: 'start', code: String(code), runId: ++workerRunId });
    } catch (error) {
      if (activeWorker) finishWorker(error);
      else { running = false; resolve(error); }
    }
  });

  const api = {
    avatar,
    objects: {
      box: (options) => createPrimitive('box', options),
      sphere: (options) => createPrimitive('sphere', options),
      clear: () => {
        for (const object of [...objects]) {
          group.remove(object); object.geometry.dispose(); object.material.dispose(); objects.delete(object);
        }
        for (const handle of workerObjects.values()) handle.remove();
        workerObjects.clear();
        invalidate();
      }
    },
    async run(code, { onLog = () => {} } = {}) {
      if (running) this.stop();
      if (typeof Worker === 'function') return runInWorker(code, onLog);
      running = true;
      cancelled = false;
      const token = {};
      this.token = token;
      const format = (value) => {
        if (typeof value === 'string') return value;
        if (value instanceof Error) return value.stack || value.message;
        if (typeof value === 'undefined') return 'undefined';
        try { return JSON.stringify(value); } catch { return String(value); }
      };
      const output = Object.fromEntries(['log', 'info', 'warn', 'error'].map((level) => [
        level, (...values) => onLog({ level, text: values.map(format).join(' ') })
      ]));
      try {
        const execute = new Function('avatar', 'objects', 'wait', 'console', '"use strict"; return (async () => {\n' + String(code) + '\n})();');
        await execute(avatar, this.objects, wait, output);
        return null;
      } catch (error) {
        return error;
      } finally {
        if (this.token === token) {
          running = false;
          move = { forward: 0, right: 0 };
          moveRemaining = 0;
          moveResolve?.();
          moveResolve = null;
          moveReject = null;
          invalidate();
        }
      }
    },
    stop() {
      if (!running) return;
      cancelled = true;
      if (activeWorker) {
        const reject = moveReject;
        moveResolve = null;
        moveReject = null;
        reject?.(new Error('Execution stopped'));
        for (const handle of workerObjects.values()) handle.remove();
        workerObjects.clear();
        finishWorker(new Error('Execution stopped'));
        return;
      }
      running = false;
      move = { forward: 0, right: 0 };
      moveRemaining = 0;
      const reject = moveReject;
      moveResolve = null;
      moveReject = null;
      reject?.(new Error('Execution stopped'));
      this.objects.clear();
    },
    dispose() {
      this.stop();
      this.objects.clear();
      offMove?.();
      offTick?.();
    },
    get running() { return running; }
  };
  return api;
}

export function installCodeLab({ x, z, group, hooks, localPlayer, camera, invalidate = () => {} }) {
  if (!localPlayer?.group) return null;
  const bx = x + 27, bz = z - 2.5;
  const hologram = createHologram({
    group, hooks, camera, width: 4.2, height: 2.9, reach: 5,
    position: new THREE.Vector3(bx, 1.85, bz),
    rotationY: 0,
    accent: '#5de3c1',
    canClick: () => {
      const p = localPlayer.group.position;
      return (p.x - bx) ** 2 + (p.z - bz) ** 2 < 25;
    }
  });
  const sandbox = new THREE.Group();
  sandbox.position.set(x + 27, 0, z - 2.5);
  group.add(sandbox);
  const runtime = createCodeLabRuntime({ group: sandbox, player: localPlayer, hooks, invalidate });
  const draft = { code: SAMPLE };

  // エディター本体をDOMで作り、ホログラムのhtml領域へそのまま投影する。
  // ダイアログは使わず、パネル上で編集・実行・停止まで完結させる。
  const editor = document.createElement('div');
  editor.className = 'code-lab-hologram-editor';
  Object.assign(editor.style, {
    boxSizing: 'border-box', width: '100%', height: '100%', padding: '10px',
    display: 'flex', flexDirection: 'column', gap: '8px',
    color: '#e8fbff', background: 'rgba(5, 18, 29, 0.96)',
    font: '13px/1.4 sans-serif', pointerEvents: 'auto', minWidth: '0'
  });
  const area = document.createElement('textarea');
  area.value = draft.code;
  area.spellcheck = false;
  area.autocapitalize = 'off';
  area.setAttribute('aria-label', 'JavaScript code');
  Object.assign(area.style, {
    boxSizing: 'border-box', width: '100%', minHeight: '0', flex: '1',
    resize: 'none', padding: '10px', color: '#d9f7ff',
    background: '#071521', border: '1px solid #39758a',
    borderRadius: '6px', outline: 'none',
    font: '16px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace',
    tabSize: '2', whiteSpace: 'pre', overflow: 'auto'
  });
  const toolbar = document.createElement('div');
  Object.assign(toolbar.style, { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flex: '0 0 auto' });
  const controls = document.createElement('div');
  Object.assign(controls.style, { display: 'flex', gap: '8px', flex: '0 0 auto', minWidth: '0' });
  const makeButton = (label, background) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    Object.assign(button.style, {
      flex: '1', padding: '8px 12px', border: '1px solid #5de3c1',
      borderRadius: '5px', color: '#fff', background,
      font: 'bold 13px sans-serif', cursor: 'pointer'
    });
    return button;
  };
  const execute = makeButton('▶ 実行', '#176b63');
  const reset = makeButton('コード例を読み込む', 'transparent');
  reset.style.flex = '0 0 auto';
  reset.style.padding = '7px 9px';
  reset.style.borderColor = '#426174';
  reset.style.color = '#b9d8e5';
  reset.style.fontWeight = 'normal';
  reset.hidden = true;
  reset.title = '現在のコードを最初のコード例に置き換えます';
  const shortcut = document.createElement('span');
  shortcut.textContent = 'Ctrl + Enter で実行';
  Object.assign(shortcut.style, { color: '#9bbac7', fontSize: '11px', whiteSpace: 'nowrap' });
  const output = document.createElement('pre');
  output.textContent = '実行結果はここに表示されます';
  Object.assign(output.style, {
    boxSizing: 'border-box', flex: '0 0 58px', minHeight: '58px',
    margin: '0', padding: '7px 9px', overflow: 'auto',
    color: '#b8d9e8', background: '#06111b',
    border: '1px solid #24485a', borderRadius: '5px',
    font: '11px/1.45 ui-monospace, SFMono-Regular, Consolas, monospace',
    whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'
  });
  const statusLine = document.createElement('output');
  statusLine.textContent = 'JavaScriptを編集して実行できます';
  Object.assign(statusLine.style, {
    flex: '0 0 auto', minHeight: '16px', color: '#a8f5df',
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
  });
  execute.setAttribute('aria-label', 'JavaScriptを実行');
  controls.append(execute);
  toolbar.append(controls, reset);
  editor.append(area, toolbar, shortcut, output, statusLine);
  const syncDraft = () => {
    draft.code = area.value;
    reset.hidden = draft.code === SAMPLE;
  };
  area.addEventListener('input', syncDraft);
  // キー入力をゲーム側へ流さない。エディター操作中の移動・ショートカット誤爆を防ぐ。
  for (const type of ['keydown', 'keyup', 'keypress']) area.addEventListener(type, event => event.stopPropagation());
  for (const control of [execute, reset]) {
    control.addEventListener('pointerdown', event => event.stopPropagation());
    control.addEventListener('click', event => event.stopPropagation());
  }
  reset.addEventListener('click', () => {
    area.value = SAMPLE;
    draft.code = SAMPLE;
    reset.hidden = true;
    output.textContent = 'コード例を読み込みました';
    statusLine.textContent = 'コード例を読み込みました';
    area.focus();
  });
  area.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') {
      event.preventDefault();
      const from = area.selectionStart, to = area.selectionEnd;
      area.setRangeText('  ', from, to, 'end');
      syncDraft();
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      execute.click();
    }
  });

  const status = (message) => hologram.setContent({ padding: 0.035, gap: 0.012, elements: [
    { type: 'text', text: 'CODE LAB  /  JAVASCRIPT', size: 'title', align: 'center', height: 0.085 },
    { type: 'html', element: editor, safety: false, interactive: true, height: 0.80 },
    { type: 'text', text: message, size: 'small', align: 'center', color: '#a8f5df', height: 0.055 }
  ]});
  async function run() {
    if (runtime.running) runtime.stop();
    draft.code = area.value;
    execute.disabled = false;
    execute.textContent = '■ 停止';
    execute.style.background = '#70452c';
    execute.setAttribute('aria-label', '実行を停止');
    output.textContent = '実行ログ\n';
    statusLine.textContent = '実行中…';
    status('実行中…');
    const error = await runtime.run(draft.code, { onLog: ({ level, text }) => {
      const prefix = level === 'log' || level === 'info' ? '' : '[' + level.toUpperCase() + '] ';
      const lines = (output.textContent + prefix + text + '\n').split('\n');
      output.textContent = lines.slice(-31).join('\n');
      output.scrollTop = output.scrollHeight;
    }});
    const message = error
      ? (error.message === 'Execution stopped' ? '停止しました' : 'エラー: ' + String(error.message || error).slice(0, 90))
      : '実行完了';
    execute.disabled = false;
    execute.textContent = '▶ 実行';
    execute.style.background = '#176b63';
    execute.setAttribute('aria-label', 'JavaScriptを実行');
    statusLine.textContent = message;
    if (error && error.message !== 'Execution stopped') {
      const detail = String(error.stack || error.message || error).split('\n').slice(0, 3).join('\n');
      output.textContent = (output.textContent + '\n' + detail).slice(-2400);
    }
    status(message);
    return error;
  }
  function stop() {
    runtime.stop();
    execute.disabled = false;
    execute.textContent = '▶ 実行';
    execute.style.background = '#176b63';
    execute.setAttribute('aria-label', 'JavaScriptを実行');
    statusLine.textContent = '停止しました';
    status('停止しました');
  }
  execute.addEventListener('click', () => {
    if (runtime.running) stop();
    else run();
  });

  status('パネル上でコードを編集して実行しよう');
  return {
    hologram, runtime,
    dispose() {
      runtime.dispose();
      hologram.dispose();
      group.remove(sandbox);
      editor.remove();
    }
  };
}
