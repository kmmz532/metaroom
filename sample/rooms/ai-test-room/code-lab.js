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
  let move = { forward: 0, right: 0 };
  let moveRemaining = 0;
  let moveResolve = null;
  const objects = new Set();
  const offMove = hooks.filter('input:move', (input) => running && moveRemaining > 0
    ? { forward: input.forward + move.forward, right: input.right + move.right }
    : input, { priority: -100 });
  const offTick = hooks.on('simulation:tick', (dt) => {
    if (!running || moveRemaining <= 0) return;
    const elapsed = Math.min(dt, 0.1);
    moveRemaining = moveRemaining <= elapsed + 1e-9 ? 0 : moveRemaining - elapsed;
    if (moveRemaining === 0) {
      move = { forward: 0, right: 0 };
      const resolve = moveResolve;
      moveResolve = null;
      resolve?.();
    }
  });

  const wait = (seconds) => new Promise((resolve, reject) => {
    if (!running || cancelled) return reject(new Error('Execution stopped'));
    moveRemaining = clampNumber(seconds, 0.01, 30, 'duration');
    moveResolve = resolve;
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
  const api = {
    avatar,
    objects: {
      box: (options) => createPrimitive('box', options),
      sphere: (options) => createPrimitive('sphere', options),
      clear: () => { for (const object of [...objects]) {
        group.remove(object); object.geometry.dispose(); object.material.dispose(); objects.delete(object);
      } invalidate(); }
    },
    async run(code) {
      if (running) this.stop();
      running = true;
      cancelled = false;
      const token = {};
      this.token = token;
      try {
        const execute = new Function('avatar', 'objects', 'wait', '"use strict"; return (async () => {\n' + String(code) + '\n})();');
        await execute(avatar, this.objects, wait);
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
          invalidate();
        }
      }
    },
    stop() {
      if (!running) return;
      cancelled = true;
      running = false;
      move = { forward: 0, right: 0 };
      moveRemaining = 0;
      moveResolve?.();
      moveResolve = null;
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

export function installCodeLab({ x, z, group, hooks, localPlayer, dialog, camera, invalidate = () => {} }) {
  if (!localPlayer?.group || !dialog) return null;
  const bx = x + 27, bz = z - 2.5;
  const hologram = createHologram({
    group, hooks, camera, width: 3.6, height: 2.5, reach: 5,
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
  const status = (message, tone = 'normal') => hologram.setContent({ elements: [
    { type: 'text', text: 'CODE LAB', size: 'title', align: 'center' },
    { type: 'text', text: message, size: 'small', align: 'center', color: '#a8f5df' },
    { type: 'row', children: [
      { type: 'button', label: 'エディターを開く', onClick: openEditor, tone: 'success' },
      { type: 'button', label: '実行', onClick: run, tone: 'normal' },
      { type: 'button', label: '停止', onClick: stop, tone: 'warning' }
    ]},
    { type: 'text', text: 'JavaScriptでアバターと3Dオブジェクトを操作しよう', size: 'small', align: 'center' }
  ]});
  async function run() {
    if (runtime.running) runtime.stop();
    status('実行中…');
    const error = await runtime.run(draft.code);
    status(error ? 'エラー: ' + String(error.message || error).slice(0, 90) : '実行完了');
    return error;
  }
  function stop() {
    runtime.stop();
    status('停止しました');
  }
  function openEditor() {
    const body = document.createElement('div');
    body.className = 'code-lab-editor';
    const area = document.createElement('textarea');
    area.value = draft.code;
    area.spellcheck = false;
    area.autocapitalize = 'off';
    area.setAttribute('aria-label', 'JavaScript code');
    area.style.cssText = 'width:min(80vw,760px);height:min(55vh,520px);font:14px/1.5 monospace;tab-size:2;white-space:pre;overflow:auto;';
    const output = document.createElement('output');
    output.style.display = 'block';
    const buttons = document.createElement('div');
    const execute = document.createElement('button');
    execute.type = 'button'; execute.className = 'btn'; execute.textContent = '実行';
    const halt = document.createElement('button');
    halt.type = 'button'; halt.className = 'btn'; halt.textContent = '停止';
    const save = () => { draft.code = area.value; };
    execute.addEventListener('click', async () => {
      save();
      dialog.closeDialog();
      output.textContent = '実行中…';
      const error = await run();
      output.textContent = error ? String(error.message || error) : '実行完了';
    });
    halt.addEventListener('click', () => { stop(); output.textContent = '停止しました'; });
    area.addEventListener('input', save);
    area.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); execute.click(); }
    });
    buttons.append(execute, halt);
    body.append(area, output, buttons);
    if (dialog.openDialog('code-lab-editor', 'Code Lab - JavaScript', body)) area.focus();
  }
  status('JavaScriptでアバターとオブジェクトを動かそう');
  return { hologram, runtime, dispose() { runtime.dispose(); hologram.dispose(); group.remove(sandbox); } };
}
