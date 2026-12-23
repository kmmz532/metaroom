import * as THREE from 'three';
import { createHologram } from 'metaroom/plugins/hologram/index.js';

// 例は「歩く→繰り返し→関数」の順に少しずつ概念が増える。
export const CODE_LAB_EXAMPLES = [
  { title: 'はじめの一歩', code: `// アバターを前に進めて、箱を置いてみよう
await avatar.walk(2);
const box = objects.box({ x: 0, y: 0.5, z: -2, color: 0x39d5ff });
await avatar.turn(90);
await avatar.walk(1);
box.move({ x: 1, y: 0, z: 0 });
console.log('できた！');
` },
  { title: '塔を積む', code: `// 繰り返しで塔を積もう。色も少しずつ変える
for (let i = 0; i < 6; i++) {
  objects.box({ x: 0, y: 0.35 + i * 0.68, z: -3, color: 0x2266ff + i * 0x221100 });
  await wait(0.25);
}
console.log('6段積んだ');
` },
  { title: '円を描く', code: `// 球を円形に並べる。sin / cos が使える
for (let i = 0; i < 12; i++) {
  const a = i / 12 * Math.PI * 2;
  objects.sphere({ x: Math.cos(a) * 2.2, y: 0.6, z: -3 + Math.sin(a) * 2.2, color: 0xff77cc });
  await wait(0.15);
}
` },
  { title: '四角く歩く', code: `// 関数にすると同じ動きを使い回せる
async function side() {
  await avatar.walk(1.2);
  await avatar.turn(90);
}
for (let i = 0; i < 4; i++) await side();
console.log('一周した');
` },
  { title: 'UIパネル', code: `// ワールド内にパネルを置いて、ボタンで操作しよう
const panel = ui.panel({ title: 'マイゲーム' });
await panel.text('スコア: 0');
await panel.button('スタート', () => console.log('ゲーム開始！'));
` },
  { title: '物理', code: `// ボールに弾む力を加えてみよう
const ball = objects.sphere({ x: 0, y: 3, z: -3 });
ball.physics({ mass: 1, restitution: 0.7, friction: 0.3 });
ball.applyImpulse({ x: 1, y: 3, z: 0 });
` }
];
const SAMPLE = CODE_LAB_EXAMPLES[0].code;

// 課題モード: 目標と判定。判定は物の状態（snapshot）だけで決まる純粋関数。
export const CODE_LAB_CHALLENGES = [
  {
    id: 'tower-5', title: '塔を5段積もう', concept: '繰り返し（for）',
    goal: '箱を5個以上、崩れずに高さ2.5m以上積む',
    hint: 'for の条件を探そう。i < 3 を i < 5 に変えると、繰り返す回数が増えるよ。',
    starter: '// ミッション: まずは3段。5段にするにはどこを変える？\nfor (let i = 0; i < 3; i++) {\n  objects.box({ x: 0, y: 0.33 + i * 0.66, z: -3 });\n  await wait(0.3);\n}\n'
  },
  {
    id: 'circle-8', title: '球で円を作ろう', concept: '変数と計算',
    goal: '球を8個以上、直径3m以上の円に並べる',
    hint: 'i は今何個目か、a は角度。i < 4 を i < 8 にして、角度の計算はそのまま使ってみよう。',
    starter: '// ミッション: まずは4個。円を完成させるには？\nfor (let i = 0; i < 4; i++) {\n  const a = i / 8 * Math.PI * 2;\n  objects.sphere({ x: Math.cos(a) * 1.8, y: 0.4, z: -3 + Math.sin(a) * 1.8 });\n  await wait(0.15);\n}\n'
  },
  {
    id: 'many-10', title: '物を10個置こう', concept: '繰り返しと座標',
    goal: '箱と球を合わせて10個以上置く',
    hint: 'i < 5 の数字を10にしてみよう。i % 5 と Math.floor(i / 5) は、物を2段に並べる計算だよ。',
    starter: '// ミッション: まずは5個。10個に増やしてみよう\nfor (let i = 0; i < 5; i++) {\n  objects.box({ x: -2 + (i % 5), y: 0.33, z: -2 - Math.floor(i / 5) });\n  await wait(0.1);\n}\n'
  }
];
export function evaluateCodeLabChallenge(id, snap) {
  const boxes = snap?.boxes ?? 0, spheres = snap?.spheres ?? 0;
  const total = snap?.objectCount ?? (boxes + spheres);
  const top = snap?.maxTop ?? 0, spread = snap?.spread ?? 0;
  const boxPositions = snap?.boxPositions ?? [];
  const spherePositions = snap?.spherePositions ?? [];
  switch (id) {
    case 'tower-5': {
      let tallestColumn = 0;
      for (const base of boxPositions) {
        const column = boxPositions
          .filter(point => Math.abs(point.x - base.x) <= 0.35 && Math.abs(point.z - base.z) <= 0.35)
          .map(point => point.y)
          .sort((a, b) => a - b);
        let current = 1;
        for (let i = 1; i < column.length; i++) {
          current = column[i] - column[i - 1] >= 0.45 && column[i] - column[i - 1] <= 0.85
            ? current + 1 : 1;
          tallestColumn = Math.max(tallestColumn, current);
        }
        tallestColumn = Math.max(tallestColumn, column.length ? 1 : 0);
      }
      const passed = boxes >= 5 && top >= 2.5 && tallestColumn >= 5;
      return { passed, message: `箱 ${boxes}/5個・高さ ${top.toFixed(1)}/2.5m・連続 ${tallestColumn}/5段` };
    }
    case 'circle-8': {
      const center = spherePositions.reduce((sum, point) => ({
        x: sum.x + point.x / Math.max(1, spherePositions.length),
        z: sum.z + point.z / Math.max(1, spherePositions.length)
      }), { x: 0, z: 0 });
      const angles = spherePositions.map(point => Math.atan2(point.z - center.z, point.x - center.x))
        .sort((a, b) => a - b);
      const radii = spherePositions.map(point => Math.hypot(point.x - center.x, point.z - center.z));
      const maxGap = angles.length > 1
        ? Math.max(...angles.map((angle, i) => (angles[(i + 1) % angles.length] - angle + Math.PI * 2) % (Math.PI * 2)))
        : Math.PI * 2;
      const radius = radii.length ? radii.reduce((sum, value) => sum + value, 0) / radii.length : 0;
      const radialSpread = radii.length ? Math.max(...radii) - Math.min(...radii) : Infinity;
      const circular = radius >= 1.5 && radialSpread <= 0.75 && maxGap <= Math.PI * 0.75;
      const passed = spheres >= 8 && spread >= 3 && circular;
      return { passed, message: `球 ${spheres}/8個・広がり ${spread.toFixed(1)}/3m` };
    }
    case 'many-10': return { passed: total >= 10, message: `物 ${total}/10個` };
    default: return { passed: false, message: '未知の課題です' };
  }
}

const CODE_LAB_COMPLETION_GROUPS = {
  'objects.': ['box', 'sphere', 'cylinder', 'cone', 'torus'],
  'avatar.': ['walk', 'strafe', 'turn', 'position'],
  'input.': ['isKeyDown'],
  'ui.': ['panel'],
  'console.': ['log', 'warn', 'error', 'info'],
  'Math.': ['PI', 'sin', 'cos', 'floor', 'ceil', 'round', 'random', 'abs', 'sqrt']
};
const CODE_LAB_COMPLETIONS = ['const', 'let', 'for', 'while', 'if', 'else', 'function', 'async', 'await', 'return', 'console', 'objects', 'avatar', 'input', 'ui', 'Math', 'true', 'false', 'null'];

export function getCodeLabCompletions(code, caret = String(code).length) {
  const before = String(code).slice(0, caret);
  const match = before.match(/(?:^|[^\w$])((?:objects|avatar|input|ui|console|Math)\.)?([A-Za-z_$][\w$]*)?$/);
  if (!match) return [];
  const group = match[1] || '';
  const prefix = match[2] || '';
  const candidates = group ? (CODE_LAB_COMPLETION_GROUPS[group] || []) : CODE_LAB_COMPLETIONS;
  return candidates.filter(item => item.toLowerCase().startsWith(prefix.toLowerCase())).slice(0, 8)
    .map(label => ({ label, insertText: label }));
}

const CODE_LAB_SIGNATURES = {
  'objects.box': 'objects.box(options?) — 箱を作成。options: x, y, z, color',
  'objects.sphere': 'objects.sphere(options?) — 球を作成。options: x, y, z, color',
  'objects.cylinder': 'objects.cylinder(options?) — 円柱を作成。options: x, y, z, color',
  'objects.cone': 'objects.cone(options?) — 円すいを作成。options: x, y, z, color',
  'objects.torus': 'objects.torus(options?) — ドーナツ形を作成。options: x, y, z, color',
  'avatar.walk': 'avatar.walk(seconds = 1) — 前へ歩く時間（秒）',
  'avatar.strafe': "avatar.strafe(seconds = 1, direction = 'right') — 横へ移動",
  'avatar.turn': 'avatar.turn(degrees = 90) — 回転角度（度）',
  'input.isKeyDown': "input.isKeyDown(key) — 'Space' などのキー状態を調べる",
  'ui.panel': 'ui.panel({ title, x, y, z, width, height }) — ワールド内UIを作成',
  'console.log': 'console.log(...values) — 実行ログへ表示',
  'wait': 'wait(seconds) — 指定した秒数だけ待つ',
  'Math.sin': 'Math.sin(radians) — サイン（ラジアン）',
  'Math.cos': 'Math.cos(radians) — コサイン（ラジアン）'
};

export function getCodeLabSignatureHelp(code, caret = String(code).length) {
  const before = String(code).slice(0, caret);
  const match = before.match(/([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\([^()]*$/);
  if (!match) return null;
  return CODE_LAB_SIGNATURES[match[1]] || null;
}

export function highlightCodeLabSyntax(code) {
  const source = String(code);
  const tokenPattern = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:const|let|var|function|return|if|else|for|while|do|break|continue|async|await|new|class|extends|try|catch|finally|throw|switch|case|default|typeof|instanceof|in|of|this|true|false|null|undefined)\b|\b(?:objects|avatar|input|ui|console|Math|metaroom|wait)\b|\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b)/g;
  let html = '', last = 0, match;
  const escape = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  while ((match = tokenPattern.exec(source))) {
    html += escape(source.slice(last, match.index));
    const token = match[0];
    const type = token.startsWith('//') || token.startsWith('/*') ? 'comment'
      : /^["'`]/.test(token) ? 'string'
      : /^\d/.test(token) ? 'number'
      : /^(objects|avatar|input|ui|console|Math|metaroom|wait)$/.test(token) ? 'api'
      : /^(const|let|var|function|return|if|else|for|while|do|break|continue|async|await|new|class|extends|try|catch|finally|throw|switch|case|default|typeof|instanceof|in|of|this|true|false|null|undefined)$/.test(token) ? 'keyword' : 'plain';
    html += type === 'plain' ? escape(token) : '<span class="cl-' + type + '">' + escape(token) + '</span>';
    last = tokenPattern.lastIndex;
  }
  return html + escape(source.slice(last));
}

export function applyCodeLabEditorKey(area, event) {
  const value = area.value;
  const start = area.selectionStart ?? value.length;
  const end = area.selectionEnd ?? start;
  const selected = value.slice(start, end);
  const pairs = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
  const insert = (text, cursor = text.length) => {
    area.setRangeText(text, start, end, 'end');
    const position = start + cursor;
    area.setSelectionRange(position, position);
  };
  if (event.key === 'Tab') {
    event.preventDefault();
    if (start !== end || event.shiftKey) {
      const blockStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      const blockEndIndex = value.indexOf('\n', end);
      const blockEnd = blockEndIndex < 0 ? value.length : blockEndIndex;
      const block = value.slice(blockStart, blockEnd);
      const lines = block.split('\n');
      const changed = lines.map(line => event.shiftKey ? line.replace(/^ {1,2}/, '') : '  ' + line).join('\n');
      area.setRangeText(changed, blockStart, blockEnd, 'end');
      area.setSelectionRange(blockStart, blockStart + changed.length);
    } else {
      insert('  ');
    }
    return true;
  }
  if (event.key === 'Backspace' && start === end && start > 0) {
    const previous = value[start - 1], next = value[start];
    if (pairs[previous] === next) {
      event.preventDefault();
      area.setRangeText('', start - 1, start + 1, 'end');
      area.setSelectionRange(start - 1, start - 1);
      return true;
    }
  }
  if (Object.values(pairs).includes(event.key) && start === end && value[start] === event.key) {
    event.preventDefault();
    area.setSelectionRange(start + 1, start + 1);
    return true;
  }
  if (pairs[event.key]) {
    event.preventDefault();
    insert(event.key + (selected || pairs[event.key]), event.key.length + selected.length);
    return true;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const indent = (value.slice(lineStart, start).match(/^\s*/) || [''])[0];
    const before = value[start - 1] || '';
    const after = value[end] || '';
    const inner = indent + (before === '{' ? '  ' : '');
    if (before === '{' && after === '}') {
      const text = '\n' + inner + '\n' + indent;
      area.setRangeText(text, start, end, 'end');
      const cursor = start + 1 + inner.length;
      area.setSelectionRange(cursor, cursor);
    } else {
      const nextIndent = before === '{' ? inner : after === '}' ? indent.slice(0, Math.max(0, indent.length - 2)) : indent;
      const text = '\n' + nextIndent;
      area.setRangeText(text, start, end, 'end');
      const cursor = start + text.length;
      area.setSelectionRange(cursor, cursor);
    }
    return true;
  }
  return false;
}

const DRAFT_KEY = 'metaroom.code-lab.draft';

export function getCodeLabErrorLine(error) {
  const stack = String(error?.stack || '');
  for (const pattern of [/metaroom-code-lab-user\.js:(\d+):\d+/, /<anonymous>:(\d+):\d+/]) {
    const match = stack.match(pattern);
    if (match) return Math.max(1, Number(match[1]) - 3);
  }
  return null;
}

const clampNumber = (value, min, max, label) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(label + ' is out of range');
  return n;
};

export function createCodeLabRuntime({ THREE: three = THREE, group, player, hooks, host, uiHost, invalidate = () => {} }) {
  let running = false;
  let cancelled = false;
  let activeWorker = null;
  let workerResolve = null;
  let workerTimeout = null;
  let workerRunId = 0;
  const workerObjects = new Map();
  const canExecute = () => running || Boolean(activeWorker) || Boolean(uiHost?.hasPanels?.());
  let move = { forward: 0, right: 0 };
  let moveRemaining = 0;
  let moveResolve = null;
  let moveReject = null;
  const objects = new Set();
  const pressedKeys = new Set();
  const isEditorTarget = target => Boolean(target?.closest?.('.code-lab-hologram-editor') || target?.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target?.tagName));
  const onKeyDown = event => { if (!isEditorTarget(event.target)) { pressedKeys.add(event.code); pressedKeys.add(event.key); } };
  const onKeyUp = event => { pressedKeys.delete(event.code); pressedKeys.delete(event.key); };
  const onWindowBlur = () => pressedKeys.clear();
  globalThis.addEventListener?.('keydown', onKeyDown);
  globalThis.addEventListener?.('keyup', onKeyUp);
  globalThis.addEventListener?.('blur', onWindowBlur);
  const activeAnimations = new Map();
  const easingFunctions = {
    linear: t => t, easeIn: t => t * t,
    easeOut: t => 1 - (1 - t) ** 2,
    easeInOut: t => t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2
  };
  const updateAnimations = (dt) => {
    for (const [mesh, animation] of activeAnimations) {
      if (!objects.has(mesh)) { activeAnimations.delete(mesh); animation.resolve(); continue; }
      animation.elapsed += Math.min(Math.max(dt, 0), 0.1);
      const raw = Math.min(1, (animation.elapsed + 1e-9) / animation.duration), t = animation.easing(raw);
      const mix = (from, to) => from + (to - from) * t;
      for (const key of ['x', 'y', 'z']) {
        if (animation.to.position[key] !== undefined) mesh.position[key] = mix(animation.from.position[key], animation.to.position[key]);
        if (animation.to.rotation[key] !== undefined) mesh.rotation[key] = mix(animation.from.rotation[key], animation.to.rotation[key]);
      }
      if (animation.to.scale !== undefined) {
        const target = typeof animation.to.scale === 'number' ? { x: animation.to.scale, y: animation.to.scale, z: animation.to.scale } : animation.to.scale;
        for (const key of ['x', 'y', 'z']) if (target[key] !== undefined) mesh.scale[key] = mix(animation.from.scale[key], target[key]);
      }
      invalidate();
      if (raw >= 1) {
        if (animation.loop) {
          animation.elapsed = 0;
          if (animation.yoyo) { const previous = animation.from; animation.from = animation.to; animation.to = previous; }
          else {
            mesh.position.set(animation.from.position.x, animation.from.position.y, animation.from.position.z);
            mesh.rotation.set(animation.from.rotation.x, animation.from.rotation.y, animation.from.rotation.z);
            mesh.scale.set(animation.from.scale.x, animation.from.scale.y, animation.from.scale.z);
          }
        } else { activeAnimations.delete(mesh); animation.resolve(); }
      }
    }
  };
  // 簡易物理: 重力・床・物の上に乗る・中心が外れたら滑って崩れる。
  const bodies = new Map(); // mesh -> {kind, half, vx, vy, vz, spin, sleeping}
  const halfOf = (mesh) => 0.325 * mesh.scale.x * (bodies.get(mesh)?.kind === 'sphere' ? 1.08 : 1);
  const vectorValue = (value = {}, label = 'vector') => ({
    x: clampNumber(value.x ?? 0, -1000, 1000, label + '.x'),
    y: clampNumber(value.y ?? 0, -1000, 1000, label + '.y'),
    z: clampNumber(value.z ?? 0, -1000, 1000, label + '.z')
  });
  const stepPhysics = (dt) => {
    const step = Math.min(Math.max(dt, 0), 0.05);
    if (!step || !bodies.size) return;
    let moved = false;
    for (const [mesh, body] of bodies) {
      if (!body.enabled || body.mass === 0 || body.sleeping) continue;
      moved = true;
      const half = halfOf(mesh);
      body.vx += body.force.x / body.mass * step;
      body.vy += (body.force.y / body.mass - 9.8 * body.gravity) * step;
      body.vz += body.force.z / body.mass * step;
      mesh.position.x += body.vx * step;
      mesh.position.y += body.vy * step;
      mesh.position.z += body.vz * step;
      mesh.rotation.z += body.spin * step;
      // 支え: 真下で重なる一番高い面（床 or 他の物の上面）
      let supportTop = 0, support = null;
      for (const other of bodies.keys()) {
        if (other === mesh) continue;
        const oh = halfOf(other);
        const overlapX = half + oh - Math.abs(mesh.position.x - other.position.x);
        const overlapZ = half + oh - Math.abs(mesh.position.z - other.position.z);
        const top = other.position.y + oh;
        if (overlapX > 0.05 && overlapZ > 0.05 && top <= mesh.position.y - half + 0.25 && top > supportTop) {
          supportTop = top; support = other;
        }
      }
      if (mesh.position.y - half <= supportTop) {
        mesh.position.y = supportTop + half;
        // 中心が支えの footprint から外れていたら滑って崩れる
        if (support) {
          const oh = halfOf(support);
          const dx = mesh.position.x - support.position.x;
          const dz = mesh.position.z - support.position.z;
          if (Math.abs(dx) > oh * 0.85 || Math.abs(dz) > oh * 0.85) {
            body.vx += Math.sign(dx || 1) * 2.2 * step * 10;
            body.vz += Math.sign(dz) * 2.2 * step * 10;
            body.spin += Math.sign(dx || 1) * 3 * step;
            body.vy = 0;
            continue;
          }
        }
        body.vy = Math.abs(body.vy) > 1.2 ? -body.vy * body.restitution : 0;
        const drag = Math.max(0, 1 - body.friction * step * 8);
        body.vx *= drag; body.vz *= drag; body.spin *= drag;
        if (body.vy === 0 && Math.hypot(body.vx, body.vz) < 0.05) {
          body.vx = body.vz = body.spin = 0;
          body.sleeping = true;
          mesh.rotation.z = Math.round(mesh.rotation.z / (Math.PI / 2)) * (Math.PI / 2);
        }
      }
      mesh.position.x = Math.max(-5.5, Math.min(5.5, mesh.position.x));
      mesh.position.z = Math.max(-8.5, Math.min(2.5, mesh.position.z));
    }
    if (moved) invalidate();
  };
  const offMove = hooks?.filter?.('input:move', (input) => canExecute() && moveRemaining > 0
    ? { forward: input.forward + move.forward, right: input.right + move.right }
    : input, { priority: -100 });
  const offTick = hooks?.on?.('simulation:tick', (dt) => {
    stepPhysics(dt);
    updateAnimations(dt);
    if (!canExecute() || moveRemaining <= 0) return;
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
    if (!canExecute() || cancelled) return reject(new Error('Execution stopped'));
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
      if (!canExecute() || cancelled) throw new Error('Execution stopped');
      const angle = clampNumber(degrees, -3600, 3600, 'degrees') * Math.PI / 180;
      // 瞬間移動だと向きが変わったことが分かりにくいので、少し時間をかけて回す。
      const from = player.group.rotation.y;
      const duration = Math.min(900, Math.max(120, Math.abs(degrees) / 270 * 1000));
      const startedAt = Date.now();
      await new Promise((resolve, reject) => {
        const step = () => {
          if (cancelled || !canExecute()) return reject(new Error('Execution stopped'));
          const t = Math.min(1, (Date.now() - startedAt) / duration);
          player.group.rotation.y = from - angle * (1 - (1 - t) ** 3);
          invalidate();
          if (t < 1) setTimeout(step, 16);
          else resolve();
        };
        step();
      });
    },
    position: () => player.group.position.toArray()
  };
  const createPrimitive = (kind, options = {}) => {
    if (!canExecute() || cancelled) throw new Error('Execution stopped');
    if (objects.size >= 100) throw new Error('Code Lab object limit reached (100)');
    const x = clampNumber(options.x ?? 0, -5, 5, 'x');
    const y = clampNumber(options.y ?? 0.5, 0.05, 5, 'y');
    const z = clampNumber(options.z ?? -2, -8, 2, 'z');
    const color = Number.isInteger(options.color) ? options.color : 0x39d5ff;
    const geometryFactories = {
      box: () => new three.BoxGeometry(0.65, 0.65, 0.65),
      sphere: () => new three.SphereGeometry(0.35, 20, 14),
      cylinder: () => new three.CylinderGeometry(0.35, 0.35, 0.7, 20),
      cone: () => new three.ConeGeometry(0.4, 0.8, 20),
      torus: () => new three.TorusGeometry(0.35, 0.12, 12, 24)
    };
    const geometryFactory = geometryFactories[kind];
    if (!geometryFactory) throw new Error('Unsupported object type: ' + kind);
    const geometry = geometryFactory();
    const mesh = new three.Mesh(geometry, new three.MeshStandardMaterial({
      color, roughness: 0.48, metalness: 0.12
    }));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    objects.add(mesh);
    bodies.set(mesh, {
      kind, vx: 0, vy: 0, vz: 0, spin: 0, sleeping: false,
      mass: 1, gravity: 1, restitution: 0.25, friction: 0.4,
      enabled: true, force: { x: 0, y: 0, z: 0 }
    });
    const handle = {
      physics: (options = {}) => {
        const body = bodies.get(mesh);
        if (!body) return false;
        if (options.mass !== undefined) body.mass = clampNumber(options.mass, 0, 1000, 'physics.mass');
        if (options.gravity !== undefined) body.gravity = clampNumber(options.gravity, 0, 5, 'physics.gravity');
        if (options.restitution !== undefined) body.restitution = clampNumber(options.restitution, 0, 1, 'physics.restitution');
        if (options.friction !== undefined) body.friction = clampNumber(options.friction, 0, 1, 'physics.friction');
        if (options.enabled !== undefined) body.enabled = Boolean(options.enabled);
        body.sleeping = false;
        invalidate();
        return true;
      },
      applyForce: (value = {}) => {
        const body = bodies.get(mesh);
        if (!body) return false;
        const force = vectorValue(value, 'force');
        body.force.x += force.x; body.force.y += force.y; body.force.z += force.z;
        body.sleeping = false;
        invalidate();
        return true;
      },
      applyImpulse: (value = {}) => {
        const body = bodies.get(mesh);
        if (!body) return false;
        const impulse = vectorValue(value, 'impulse');
        if (body.mass > 0) {
          body.vx += impulse.x / body.mass;
          body.vy += impulse.y / body.mass;
          body.vz += impulse.z / body.mass;
        }
        body.sleeping = false;
        invalidate();
        return true;
      },
      clearForce: () => {
        const body = bodies.get(mesh);
        if (!body) return false;
        body.force = { x: 0, y: 0, z: 0 };
        invalidate();
        return true;
      },
      velocity: (value) => {
        const body = bodies.get(mesh);
        if (!body) return null;
        if (value === undefined) return { x: body.vx, y: body.vy, z: body.vz };
        const velocity = vectorValue(value, 'velocity');
        body.vx = velocity.x; body.vy = velocity.y; body.vz = velocity.z;
        body.sleeping = false;
        invalidate();
        return true;
      },
      animate: (properties = {}, options = {}) => {
        const duration = clampNumber(options.duration ?? 1, 0.01, 60, 'animation duration');
        const easing = easingFunctions[options.easing || 'easeInOut'];
        if (!easing) throw new Error('easing must be linear, easeIn, easeOut or easeInOut');
        const from = { position: { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z }, rotation: { x: mesh.rotation.x, y: mesh.rotation.y, z: mesh.rotation.z }, scale: { x: mesh.scale.x, y: mesh.scale.y, z: mesh.scale.z } };
        const to = { position: { ...from.position }, rotation: { ...from.rotation }, scale: { ...from.scale } };
        for (const key of ['x', 'y', 'z']) {
          if (properties.position?.[key] !== undefined) to.position[key] = clampNumber(properties.position[key], -20, 20, 'position.' + key);
          if (properties.rotation?.[key] !== undefined) to.rotation[key] = clampNumber(properties.rotation[key], -3600, 3600, 'rotation.' + key) * Math.PI / 180;
        }
        if (typeof properties.scale === 'number') {
          const scale = clampNumber(properties.scale, 0.1, 5, 'scale');
          to.scale = { x: scale, y: scale, z: scale };
        } else if (properties.scale && typeof properties.scale === 'object') {
          for (const key of ['x', 'y', 'z']) if (properties.scale[key] !== undefined) to.scale[key] = clampNumber(properties.scale[key], 0.1, 5, 'scale.' + key);
        }
        activeAnimations.get(mesh)?.resolve();
        const body = bodies.get(mesh); if (body) body.sleeping = true;
        return new Promise((resolve, reject) => activeAnimations.set(mesh, { from, to, duration, elapsed: 0, easing, loop: Boolean(options.loop), yoyo: Boolean(options.yoyo), resolve, reject }));
      },
      stopAnimation: () => { const animation = activeAnimations.get(mesh); if (animation) { activeAnimations.delete(mesh); animation.resolve(); } },
      move: (p = {}) => {
        const b = bodies.get(mesh); if (b) b.sleeping = false;
        mesh.position.x += clampNumber(p.x ?? 0, -10, 10, 'x');
        mesh.position.y += clampNumber(p.y ?? 0, -10, 10, 'y');
        mesh.position.z += clampNumber(p.z ?? 0, -10, 10, 'z');
        invalidate();
      },
      rotate: (degrees = 0) => {
        mesh.rotation.y += clampNumber(degrees, -3600, 3600, 'degrees') * Math.PI / 180;
        invalidate();
      },
      scale: (value = 1) => {
        const s = clampNumber(value, 0.1, 5, 'scale');
        mesh.scale.setScalar(s);
        const b = bodies.get(mesh); if (b) b.sleeping = false;
        invalidate();
      },
      color: (value = 0x39d5ff) => { mesh.material.color.set(Number(value)); invalidate(); },
      opacity: (value = 1) => {
        const opacity = clampNumber(value, 0, 1, 'opacity');
        mesh.material.opacity = opacity;
        mesh.material.transparent = opacity < 1;
        mesh.material.needsUpdate = true;
        invalidate();
      },
      emissive: (value = 0x000000, intensity = 1) => {
        mesh.material.emissive.set(Number(value));
        mesh.material.emissiveIntensity = clampNumber(intensity, 0, 5, 'emissive intensity');
        invalidate();
      },
      visible: (value = true) => { mesh.visible = Boolean(value); invalidate(); },
      remove: () => {
        if (!objects.has(mesh)) return false;
        handle.stopAnimation();
        group.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        objects.delete(mesh);
        bodies.delete(mesh);
        invalidate();
        return true;
      }
    };
    invalidate();
    return handle;
  };
  const finishWorker = (error) => {
    const worker = activeWorker;
    const keepWorkerForUi = !error && Boolean(uiHost?.hasPanels?.());
    activeWorker = null;
    if (workerTimeout !== null) clearTimeout(workerTimeout);
    workerTimeout = null;
    worker?.terminate();
    if (error) uiHost?.dispose?.();
    if (!keepWorkerForUi) workerObjects.clear();
    running = false;
    move = { forward: 0, right: 0 };
    moveRemaining = 0;
    const settleMove = error ? moveReject : moveResolve;
    moveResolve = null;
    moveReject = null;
    settleMove?.(error ? new Error('Execution stopped') : undefined);
    invalidate();
    const resolve = workerResolve;
    workerResolve = null;
    resolve?.(error || null);
  };
  const runInWorker = (code, onLog) => new Promise((resolve) => {
    if (activeWorker) {
      activeWorker.terminate();
      activeWorker = null;
      uiHost?.dispose?.();
      workerObjects.clear();
    }
    running = true;
    cancelled = false;
    try {
      const worker = new Worker(new URL('./code-lab.worker.js', import.meta.url), { type: 'module' });
      activeWorker = worker;
      workerResolve = resolve;
      workerTimeout = setTimeout(() => finishWorker(new Error('Execution timed out after 60 seconds')), 60_000);
      const dispatch = async (method, args) => {
        if (activeWorker !== worker) throw new Error('Execution stopped');
        switch (method) {
          case 'avatar.walk': return avatar.walk(args.seconds);
          case 'avatar.strafe': return avatar.strafe(args.seconds, args.direction);
          case 'avatar.turn': return avatar.turn(args.degrees);
          case 'avatar.position': return avatar.position();
          case 'input.isKeyDown': return pressedKeys.has(String(args.key));
          case 'ui.create': return uiHost?.createPanel(args.id, args.options, callbackId => worker.postMessage({ type: 'ui-event', panelId: args.id, callbackId }));
          case 'ui.add': return uiHost?.addElement(args.id, args.element);
          case 'ui.clear': return uiHost?.clearPanel(args.id);
          case 'ui.remove': return uiHost?.removePanel(args.id);
          case 'metaroom.call': {
            if (!host?.plugins?.get) throw new Error('Metaroom host API is unavailable');
            const pluginName = String(args.plugin || '');
            const methodName = String(args.method || '');
            if (!pluginName || !methodName) throw new Error('plugin and method are required');
            const plugin = host.plugins.get(pluginName);
            const method = plugin?.[methodName];
            if (typeof method !== 'function') throw new Error('Metaroom API not found: ' + pluginName + '.' + methodName);
            return await method.apply(plugin, Array.isArray(args.args) ? args.args : []);
          }
          case 'wait': return wait(args.seconds);
          case 'objects.create': {
            const handle = createPrimitive(args.kind, args.options);
            workerObjects.set(args.id, handle);
            return true;
          }
          case 'objects.animate': return workerObjects.get(args.id)?.animate(args.properties, args.options);
          case 'objects.stopAnimation': return workerObjects.get(args.id)?.stopAnimation();
          case 'objects.physics': return workerObjects.get(args.id)?.physics(args.options);
          case 'objects.applyForce': return workerObjects.get(args.id)?.applyForce(args.force);
          case 'objects.applyImpulse': return workerObjects.get(args.id)?.applyImpulse(args.impulse);
          case 'objects.clearForce': return workerObjects.get(args.id)?.clearForce();
          case 'objects.velocity': return workerObjects.get(args.id)?.velocity(args.value);
          case 'objects.move': return workerObjects.get(args.id)?.move(args.position);
          case 'objects.rotate': return workerObjects.get(args.id)?.rotate(args.degrees);
          case 'objects.scale': return workerObjects.get(args.id)?.scale(args.value);
          case 'objects.color': return workerObjects.get(args.id)?.color(args.value);
          case 'objects.opacity': return workerObjects.get(args.id)?.opacity(args.value);
          case 'objects.emissive': return workerObjects.get(args.id)?.emissive(args.value, args.intensity);
          case 'objects.visible': return workerObjects.get(args.id)?.visible(args.value);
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
            if (data.id === undefined) return;
            try {
              worker.postMessage({ type: 'response', id: data.id, value });
            } catch (error) {
              worker.postMessage({
                type: 'response',
                id: data.id,
                error: 'API result cannot be transferred to Code Lab: ' + String(error?.message || error)
              });
            }
          }).catch((error) => {
            if (data.id !== undefined) worker.postMessage({ type: 'response', id: data.id, error: String(error?.message || error) });
            else worker.postMessage({ type: 'command-error', error: String(error?.message || error) });
          });
        } else if (data.type === 'ui-callbacks-idle') {
          if (!running && !uiHost?.hasPanels?.()) finishWorker(null);
        } else if (data.type === 'complete') {
          const error = data.error ? Object.assign(new Error(data.error.message), { stack: data.error.stack }) : null;
          if (!error && uiHost?.hasPanels?.()) {
            if (workerTimeout !== null) clearTimeout(workerTimeout);
            workerTimeout = null;
            running = false;
            move = { forward: 0, right: 0 };
            moveRemaining = 0;
            invalidate();
            const done = workerResolve;
            workerResolve = null;
            done?.(null);
          } else finishWorker(error);
        }
      };
      worker.onerror = (event) => finishWorker(new Error(event.message || 'Code Lab worker failed'));
      worker.onmessageerror = () => finishWorker(new Error('Code Lab worker message could not be deserialized'));
      worker.postMessage({ type: 'start', code: String(code), runId: ++workerRunId });
    } catch (error) {
      if (activeWorker) finishWorker(error);
      else { running = false; resolve(error); }
    }
  });

  const metaroom = {
    call: async (pluginName, methodName, ...args) => {
      if (!host?.plugins?.get) throw new Error('Metaroom host API is unavailable');
      if (typeof pluginName !== 'string' || typeof methodName !== 'string') throw new Error('plugin and method must be strings');
      const plugin = host.plugins.get(pluginName);
      const method = plugin?.[methodName];
      if (typeof method !== 'function') throw new Error('Metaroom API not found: ' + pluginName + '.' + methodName);
      return await method.apply(plugin, args);
    },
    plugins: {
      get: (pluginName) => new Proxy({}, {
        get: (_target, methodName) => methodName === 'then' ? undefined
          : (...args) => metaroom.call(pluginName, String(methodName), ...args)
      })
    }
  };
  let fallbackPanelId = 0;
  const ui = {
    panel: (options = {}) => {
      if (!uiHost) throw new Error('Code Lab UI host is unavailable');
      const id = 'fallback-ui-' + (++fallbackPanelId);
      uiHost.createPanel(id, options, callbackId => callbacks.get(callbackId)?.());
      const callbacks = new Map();
      return {
        text: value => uiHost.addElement(id, { type: 'text', text: String(value) }),
        button: (label, callback) => {
          if (typeof callback !== 'function') throw new Error('ui.button needs a callback');
          const callbackId = 'fallback-callback-' + callbacks.size;
          callbacks.set(callbackId, callback);
          return uiHost.addElement(id, { type: 'button', label: String(label), callbackId, onClick: callback });
        },
        clear: () => { callbacks.clear(); return uiHost.clearPanel(id); },
        remove: () => { callbacks.clear(); return uiHost.removePanel(id); }
      };
    }
  };
  const api = {
    avatar,
    input: { isKeyDown: key => pressedKeys.has(String(key)) },
    metaroom,
    ui,
    objects: {
      box: (options) => createPrimitive('box', options),
      sphere: (options) => createPrimitive('sphere', options),
      cylinder: (options) => createPrimitive('cylinder', options),
      cone: (options) => createPrimitive('cone', options),
      torus: (options) => createPrimitive('torus', options),
      clear: () => {
        for (const animation of activeAnimations.values()) animation.resolve();
        activeAnimations.clear();
        for (const object of [...objects]) {
          group.remove(object); object.geometry.dispose(); object.material.dispose(); objects.delete(object); bodies.delete(object);
        }
        // objects Set 側ですべて破棄済み。handle.remove() を重ねて呼ばない。
        workerObjects.clear();
        invalidate();
      }
    },
    async run(code, { onLog = () => {} } = {}) {
      if (running || activeWorker) this.stop();
      else if (uiHost?.hasPanels?.()) uiHost.dispose?.();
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
        const execute = new Function('avatar', 'objects', 'wait', 'console', 'metaroom', 'input', 'ui', '"use strict"; return (async () => {\n' + String(code) + '\n})();\n//# sourceURL=metaroom-code-lab-user.js');
        await execute(avatar, this.objects, wait, output, metaroom, this.input, ui);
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
      if (!running && !activeWorker) return;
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
      for (const animation of activeAnimations.values()) animation.reject(new Error('Execution stopped'));
      activeAnimations.clear();
      const reject = moveReject;
      moveResolve = null;
      moveReject = null;
      reject?.(new Error('Execution stopped'));
      this.objects.clear();
    },
    dispose() {
      this.stop();
      if (activeWorker) { activeWorker.terminate(); activeWorker = null; }
      if (workerTimeout !== null) clearTimeout(workerTimeout);
      workerTimeout = null;
      this.objects.clear();
      offMove?.();
      offTick?.();
      globalThis.removeEventListener?.('keydown', onKeyDown);
      globalThis.removeEventListener?.('keyup', onKeyUp);
      globalThis.removeEventListener?.('blur', onWindowBlur);
      pressedKeys.clear();
      uiHost?.dispose?.();
    },
    get running() { return running; },
    get objectCount() { return objects.size; },
    stepPhysics,
    snapshot() {
      let boxes = 0, spheres = 0, maxTop = 0;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      const boxPositions = [], spherePositions = [];
      for (const [mesh, body] of bodies) {
        const point = { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z };
        if (body.kind === 'sphere') { spheres++; spherePositions.push(point); }
        else if (body.kind === 'box') { boxes++; boxPositions.push(point); }
        maxTop = Math.max(maxTop, mesh.position.y + halfOf(mesh));
        minX = Math.min(minX, mesh.position.x); maxX = Math.max(maxX, mesh.position.x);
        minZ = Math.min(minZ, mesh.position.z); maxZ = Math.max(maxZ, mesh.position.z);
      }
      const spread = bodies.size ? Math.max(maxX - minX, maxZ - minZ) : 0;
      return { objectCount: objects.size, boxes, spheres, maxTop, spread, boxPositions, spherePositions };
    }
  };
  return api;
}

export function installCodeLab({ x, z, group, hooks, host, localPlayer, camera, nameplate, invalidate = () => {} }) {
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
  const docsHologram = createHologram({
    group, hooks, camera, width: 2.65, height: 2.9, reach: 5,
    position: new THREE.Vector3(bx + 3.75, 1.85, bz - 0.15),
    rotationY: 0, accent: '#79b8ff',
    canClick: () => {
      const p = localPlayer.group.position;
      const dx = p.x - (bx + 3.75), dz = p.z - (bz - 0.15);
      return dx * dx + dz * dz < 25;
    }
  });
  const docs = document.createElement('div');
  docs.className = 'code-lab-hologram-docs';
  Object.assign(docs.style, {
    boxSizing: 'border-box', width: '100%', height: '100%', overflowY: 'auto',
    padding: '12px', color: '#e8f4ff', background: 'rgba(7, 17, 34, 0.97)',
    font: '12px/1.55 sans-serif', pointerEvents: 'auto'
  });
  const docsTitle = document.createElement('h3');
  docsTitle.textContent = 'CODE LAB DOCS';
  Object.assign(docsTitle.style, { margin: '0 0 8px', color: '#9bcaff', fontSize: '16px' });
  docs.append(docsTitle);
  const addDoc = (heading, body) => {
    const section = document.createElement('section');
    section.style.marginBottom = '12px';
    const title = document.createElement('strong');
    title.textContent = heading;
    title.style.color = '#79e6cf';
    const description = document.createElement('p');
    description.textContent = body;
    description.style.margin = '3px 0 0';
    section.append(title, description);
    docs.append(section);
  };
  addDoc('objects', 'box / sphere / cylinder / cone / torus で3Dオブジェクトを作成。move・rotate・scale・color・animate・physics で操作。');
  addDoc('avatar', 'walk(距離) / strafe(距離) / turn(角度) / position() でアバターを動かす。');
  addDoc('input', "await input.isKeyDown('Space') でキー入力を調べる。");
  addDoc('ui', "ui.panel({ title }) でワールド内にUIを作成。panel.text() / panel.button() が使える。");
  addDoc('wait / console', "await wait(秒) で待機。console.log() で実行ログを表示。");
  addDoc('JavaScript', 'const / let / if / else / for / while / function / async / await が使える。配列・Math・文字列も利用可能。');
  addDoc('例', 'objects.sphere({ x: 0, y: 1, z: -3 });');
  const addDocInsert = (label, code) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '＋ ' + label;
    Object.assign(button.style, {
      display: 'block', width: '100%', margin: '5px 0', padding: '7px',
      border: '1px solid #426174', borderRadius: '5px',
      color: '#d9f7ff', background: '#173448', textAlign: 'left',
      font: '11px ui-monospace, monospace', cursor: 'pointer'
    });
    button.addEventListener('pointerdown', event => event.preventDefault());
    button.addEventListener('click', event => {
      event.stopPropagation();
      const at = area.selectionStart ?? area.value.length;
      area.setRangeText(code, at, area.selectionEnd ?? at, 'end');
      syncDraft();
      refreshEditorDecorations();
      area.focus();
    });
    docs.append(button);
  };
  addDocInsert('箱を作る', "objects.box({ x: 0, y: 0.5, z: -2 });\n");
  addDocInsert('球を作る', "objects.sphere({ x: 0, y: 1, z: -3 });\n");
  addDocInsert('アバターを歩かせる', 'await avatar.walk(1);\n');
  addDocInsert('繰り返し', 'for (let i = 0; i < 5; i++) {\n  objects.box({ x: i, y: 0.5, z: -3 });\n}\n');
  docsHologram.setContent({ padding: 0.04, gap: 0.02, elements: [
    { type: 'html', element: docs, safety: false, interactive: true, height: 0.94 }
  ] });
  const sandbox = new THREE.Group();
  sandbox.position.set(x + 27, 0, z - 2.5);
  group.add(sandbox);
  // 置いた物の座標が読めるよう、床に1m格子と原点の印を出す。
  const grid = new THREE.GridHelper(6, 6, 0x5de3c1, 0x2a5a66);
  grid.position.set(0, 0.02, -3);
  grid.material.transparent = true;
  grid.material.opacity = 0.4;
  sandbox.add(grid);
  const originMark = new THREE.Mesh(
    new THREE.RingGeometry(0.16, 0.22, 24),
    new THREE.MeshBasicMaterial({ color: 0x5de3c1, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
  );
  originMark.rotation.x = -Math.PI / 2;
  originMark.position.set(0, 0.03, 0);
  sandbox.add(originMark);
  nameplate?.(29.45, 0.62, -2.15, 0);
  const uiPanels = new Map();
  const uiHost = {
    createPanel(id, options = {}, onEvent = () => {}) {
      if (uiPanels.size >= 8) throw new Error('Code Lab UI panel limit reached (8)');
      if (uiPanels.has(id)) throw new Error('Code Lab UI panel already exists: ' + id);
      const px = clampNumber(options.x ?? 2.4, -5, 5, 'ui panel x');
      const py = clampNumber(options.y ?? 2.0, 0.5, 4, 'ui panel y');
      const pz = clampNumber(options.z ?? -3.5, -8, 2, 'ui panel z');
      const width = clampNumber(options.width ?? 2.2, 1, 3.5, 'ui panel width');
      const height = clampNumber(options.height ?? 2.0, 0.8, 3, 'ui panel height');
      const title = String(options.title ?? 'Code Lab').slice(0, 50);
      const hologramPanel = createHologram({
        group, hooks, camera, width, height, reach: 5,
        position: new THREE.Vector3(bx + px, py, bz + pz),
        rotationY: 0, accent: '#5de3c1',
        canClick: () => (localPlayer.group.position.x - (bx + px)) ** 2 + (localPlayer.group.position.z - (bz + pz)) ** 2 < 25
      });
      const state = { hologram: hologramPanel, title, elements: [], onEvent };
      const refresh = () => hologramPanel.setContent({ padding: 0.07, gap: 0.025, elements: [
        { type: 'text', text: state.title, size: 'title', align: 'center', height: 0.11 },
        ...state.elements
      ] });
      state.refresh = refresh;
      uiPanels.set(id, state);
      refresh();
      return true;
    },
    addElement(id, element) {
      const state = uiPanels.get(id);
      if (!state) throw new Error('Code Lab UI panel not found: ' + id);
      if (state.elements.length >= 8) throw new Error('Code Lab UI element limit reached (8)');
      if (element?.type === 'text') {
        state.elements.push({ type: 'text', text: String(element.text ?? '').slice(0, 200), size: 'body', height: 0.10 });
      } else if (element?.type === 'button') {
        const callbackId = String(element.callbackId ?? '');
        if (!callbackId) throw new Error('UI button callback is required');
        state.elements.push({ type: 'button', label: String(element.label ?? 'Button').slice(0, 40), tone: 'success', height: 0.11, onClick: () => state.onEvent(callbackId) });
      } else throw new Error('Unsupported Code Lab UI element');
      state.refresh();
      return true;
    },
    clearPanel(id) {
      const state = uiPanels.get(id);
      if (!state) return false;
      state.elements = [];
      state.refresh();
      return true;
    },
    removePanel(id) {
      const state = uiPanels.get(id);
      if (!state) return false;
      state.hologram.dispose();
      uiPanels.delete(id);
      return true;
    },
    hasPanels() { return uiPanels.size > 0; },
    dispose() { for (const id of [...uiPanels.keys()]) this.removePanel(id); }
  };
  const runtime = createCodeLabRuntime({ group: sandbox, player: localPlayer, hooks, host, uiHost, invalidate });
  let saved = null;
  try { saved = globalThis.localStorage?.getItem(DRAFT_KEY); } catch { /* 保存できない環境では初期例 */ }
  const draft = { code: saved || SAMPLE };
  let exampleIndex = Math.max(0, CODE_LAB_EXAMPLES.findIndex(e => e.code === draft.code));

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
  area.setAttribute('aria-label', 'コード入力');
  area.setAttribute('autocomplete', 'off');
  area.setAttribute('autocorrect', 'off');
  area.setAttribute('autocapitalize', 'off');
  area.inputMode = 'text';
  area.enterKeyHint = 'enter';
  Object.assign(area.style, {
    boxSizing: 'border-box', width: '100%', minHeight: '0', flex: '1',
    resize: 'none', padding: '10px', color: '#d9f7ff',
    background: '#071521', border: '1px solid #39758a',
    borderRadius: '6px', outline: 'none',
    font: '16px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace',
    tabSize: '2', whiteSpace: 'pre', overflow: 'auto'
  });
  const codeSurface = document.createElement('div');
  Object.assign(codeSurface.style, { position: 'relative', flex: '1 1 0', minHeight: '0', overflow: 'hidden', borderRadius: '6px', background: '#071521' });
  const highlight = document.createElement('pre');
  highlight.setAttribute('aria-hidden', 'true');
  Object.assign(highlight.style, {
    position: 'absolute', inset: '0', boxSizing: 'border-box', margin: '0', padding: '10px',
    overflow: 'hidden', pointerEvents: 'none', whiteSpace: 'pre', tabSize: '2',
    font: '16px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace',
    color: '#d9f7ff', zIndex: '1'
  });
  const signatureHelp = document.createElement('div');
  Object.assign(signatureHelp.style, {
    display: 'none', flex: '0 0 auto', padding: '5px 8px', border: '1px solid #426174',
    borderRadius: '5px', background: '#102b3b', color: '#b9e7ff',
    font: '11px/1.4 ui-monospace, monospace'
  });
  area.style.position = 'absolute';
  area.style.inset = '0';
  area.style.zIndex = '2';
  area.style.height = '100%';
  area.style.background = 'transparent';
  area.style.color = 'transparent';
  area.style.caretColor = '#ffffff';
  area.style.webkitTextFillColor = 'transparent';
  area.style.overflow = 'auto';
  area.style.whiteSpace = 'pre';
  area.style.wordWrap = 'normal';
  area.style.pointerEvents = 'auto';
  area.style.touchAction = 'pan-y';
  area.style.userSelect = 'text';
  area.style.webkitUserSelect = 'text';
  codeSurface.append(highlight, area);
  const refreshEditorDecorations = () => {
    highlight.innerHTML = highlightCodeLabSyntax(area.value) + (area.value.endsWith('\\n') ? ' ' : '');
    highlight.scrollTop = area.scrollTop;
    highlight.scrollLeft = area.scrollLeft;
    const signature = getCodeLabSignatureHelp(area.value, area.selectionStart ?? area.value.length);
    signatureHelp.textContent = signature || '';
    signatureHelp.style.display = signature ? 'block' : 'none';
  };
  const highlightTheme = document.createElement('style');
  highlightTheme.textContent = '.cl-keyword{color:#c792ea}.cl-string{color:#c3e88d}.cl-number{color:#f78c6c}.cl-comment{color:#78909c}.cl-api{color:#82aaff;font-weight:600}';
  codeSurface.append(highlightTheme);
  const completionList = document.createElement('div');
  Object.assign(completionList.style, {
    display: 'none', flex: '0 0 auto', maxHeight: '104px', overflowY: 'auto',
    padding: '4px', border: '1px solid #426174', borderRadius: '5px',
    background: '#0b2030', color: '#d9f7ff', font: '12px ui-monospace, monospace'
  });
  const showCompletions = (force = false) => {
    const items = getCodeLabCompletions(area.value, area.selectionStart ?? area.value.length);
    completionList.replaceChildren();
    if (!items.length || (!force && !/[.\\w$]$/.test(area.value.slice(0, area.selectionStart ?? area.value.length)))) {
      completionList.style.display = 'none';
      return;
    }
    for (const item of items) {
      const option = document.createElement('button');
      option.type = 'button';
      option.textContent = item.label;
      Object.assign(option.style, {
        margin: '2px', padding: '4px 7px', border: '1px solid #426174',
        borderRadius: '4px', color: '#d9f7ff', background: '#173448',
        font: '12px ui-monospace, monospace'
      });
      option.addEventListener('pointerdown', event => event.preventDefault());
      option.addEventListener('click', event => {
        event.stopPropagation();
        const start = area.selectionStart ?? area.value.length;
        const before = area.value.slice(0, start);
        const match = before.match(/[A-Za-z_$][\\w$]*$/);
        const from = match ? start - match[0].length : start;
        area.setRangeText(item.insertText, from, start, 'end');
        syncDraft();
        refreshEditorDecorations();
        completionList.style.display = 'none';
        area.focus();
      });
      completionList.append(option);
    }
    completionList.style.display = 'flex';
    completionList.style.flexWrap = 'wrap';
  };
  const toolbar = document.createElement('div');
  Object.assign(toolbar.style, { display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start', gap: '6px', flex: '0 0 auto' });
  const controls = document.createElement('div');
  Object.assign(controls.style, { display: 'flex', flexWrap: 'wrap', gap: '6px', flex: '0 0 auto', minWidth: '0', width: '100%' });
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
  execute.style.flex = '1 1 100%';
  execute.style.minHeight = '44px';
  execute.style.fontSize = '16px';
  execute.style.order = '-1';
  const challengeButton = makeButton('ミッション 0/3', 'transparent');
  const hintButton = makeButton('ヒント', 'transparent');
  hintButton.hidden = true;
  const shareButton = makeButton('共有する', 'transparent');
  const sharedButton = makeButton('みんなのコード', 'transparent');
  sharedButton.disabled = true;
  for (const b of [challengeButton, hintButton, shareButton, sharedButton]) {
    b.style.flex = '0 0 auto'; b.style.padding = '7px 9px';
    b.style.borderColor = '#426174'; b.style.color = '#b9d8e5'; b.style.fontWeight = 'normal';
  }
  let challengeIndex = -1;
  let challengeJudgeTimer = null;
  let sharedCode = null;
  const cleared = new Set();
  try { for (const id of JSON.parse(globalThis.localStorage?.getItem('metaroom.code-lab.cleared') || '[]')) cleared.add(id); } catch { /* 任意 */ }
  challengeButton.textContent = 'ミッション ' + cleared.size + '/' + CODE_LAB_CHALLENGES.length;
  const judge = () => {
    if (challengeIndex < 0) return null;
    const challenge = CODE_LAB_CHALLENGES[challengeIndex];
    const result = evaluateCodeLabChallenge(challenge.id, runtime.snapshot());
    if (result.passed && !cleared.has(challenge.id)) {
      cleared.add(challenge.id);
      try { globalThis.localStorage?.setItem('metaroom.code-lab.cleared', JSON.stringify([...cleared])); } catch { /* 任意 */ }
    }
    const message = (result.passed ? '★ ミッションクリア！ ' : 'ミッション「' + challenge.title + '」 ') + result.message;
    if (result.passed) {
      challengeButton.textContent = 'ミッション ' + cleared.size + '/' + CODE_LAB_CHALLENGES.length + ' ★';
      output.textContent += '\n\nクリア！ ' + challenge.concept + ' を使えたね。次のミッションにも挑戦しよう。';
    } else {
      output.textContent += '\n\nヒントが必要なら「ヒント」を押してみよう。';
    }
    statusLine.textContent = message;
    status();
    return result;
  };
  challengeButton.addEventListener('click', (event) => {
    event.stopPropagation();
    runtime.stop();
    if (challengeJudgeTimer !== null) clearTimeout(challengeJudgeTimer);
    challengeJudgeTimer = null;
    challengeIndex = (challengeIndex + 1) % (CODE_LAB_CHALLENGES.length + 1);
    if (challengeIndex === CODE_LAB_CHALLENGES.length) {
      challengeIndex = -1;
      challengeButton.textContent = 'ミッション ' + cleared.size + '/' + CODE_LAB_CHALLENGES.length;
      hintButton.hidden = true;
      statusLine.textContent = 'ミッションを終了しました';
      status('ミッションを終了しました');
      return;
    }
    const challenge = CODE_LAB_CHALLENGES[challengeIndex];
    runtime.objects.clear();
    hintButton.hidden = false;
    challengeButton.textContent = 'ミッション ' + (challengeIndex + 1) + '/' + CODE_LAB_CHALLENGES.length + ' · ' + cleared.size + '★';
    area.value = challenge.starter;
    syncDraft();
    refreshEditorDecorations();
    showCompletions();
    const message = challenge.concept + ' · ' + challenge.title + ': ' + challenge.goal;
    output.textContent = message + '\nコードを少し変えて実行しよう。できたかどうかは自動でチェックするよ。';
    statusLine.textContent = message;
    status();
  });
  hintButton.addEventListener('click', (event) => {
    event.stopPropagation();
    if (challengeIndex < 0) return;
    const challenge = CODE_LAB_CHALLENGES[challengeIndex];
    output.textContent = challenge.concept + '\nヒント: ' + challenge.hint;
    statusLine.textContent = challenge.concept + ' のヒント';
    status(challenge.concept + ' のヒント');
  });
  shareButton.addEventListener('click', (event) => {
    event.stopPropagation();
    const code = area.value.slice(0, 8000);
    hooks?.emit?.('multiplayer:send', 'code-lab:share', { code });
    const message = 'コードを共有しました（受け取った人は「みんなのコード」で読み込めます）';
    statusLine.textContent = message;
    status(message);
  });
  sharedButton.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!sharedCode) return;
    runtime.stop();
    area.value = sharedCode;
    syncDraft();
    refreshEditorDecorations();
    showCompletions();
    const message = '共有されたコードを読み込みました。内容を見てから実行してね';
    statusLine.textContent = message;
    status(message);
  });
  const offMultiplayer = hooks?.on?.('multiplayer:event', (name, data) => {
    if (name !== 'code-lab:share' || typeof data?.code !== 'string' || !data.code || data.code.length > 8000) return;
    sharedCode = data.code;
    sharedButton.disabled = false;
    sharedButton.style.color = '#a8f5df';
    statusLine.textContent = 'コードが共有されました。「みんなのコード」で読み込めます';
    status('コードが共有されました');
  });
  const nextExample = makeButton('次の例', 'transparent');
  const clearObjects = makeButton('物を消す', 'transparent');
  const reset = makeButton('コード例を読み込む', 'transparent');
  for (const b of [nextExample, clearObjects]) {
    b.style.flex = '0 0 auto'; b.style.padding = '7px 9px';
    b.style.borderColor = '#426174'; b.style.color = '#b9d8e5'; b.style.fontWeight = 'normal';
  }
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
  execute.setAttribute('aria-label', '実行');
  controls.append(execute, nextExample, clearObjects, challengeButton, hintButton, shareButton, sharedButton);
  toolbar.append(controls, reset);
  const syncDraft = () => {
    draft.code = area.value;
    reset.hidden = draft.code === CODE_LAB_EXAMPLES[exampleIndex].code;
    try { globalThis.localStorage?.setItem(DRAFT_KEY, draft.code); } catch { /* 保存は任意 */ }
  };
  area.addEventListener('input', () => { syncDraft(); refreshEditorDecorations(); showCompletions(); });
  area.addEventListener('scroll', () => { highlight.scrollTop = area.scrollTop; highlight.scrollLeft = area.scrollLeft; });
  area.addEventListener('click', refreshEditorDecorations);
  area.addEventListener('keyup', refreshEditorDecorations);
  // キー入力をゲーム側へ流さない。エディター操作中の移動・ショートカット誤爆を防ぐ。
  for (const type of ['keydown', 'keyup', 'keypress']) area.addEventListener(type, event => event.stopPropagation());
  for (const control of [execute, reset, nextExample, clearObjects, challengeButton, hintButton, shareButton, sharedButton]) {
    control.addEventListener('pointerdown', event => event.stopPropagation());
    control.addEventListener('click', event => event.stopPropagation());
  }
  const loadExample = (index) => {
    runtime.stop();
    exampleIndex = ((index % CODE_LAB_EXAMPLES.length) + CODE_LAB_EXAMPLES.length) % CODE_LAB_EXAMPLES.length;
    const example = CODE_LAB_EXAMPLES[exampleIndex];
    area.value = example.code;
    syncDraft();
    refreshEditorDecorations();
    showCompletions();
    const message = '例「' + example.title + '」(' + (exampleIndex + 1) + '/' + CODE_LAB_EXAMPLES.length + ')';
    output.textContent = (example.lesson || message) + '\n\nコードを変えて、実行結果の違いを観察してみよう。';
    statusLine.textContent = message;
    status(message);
    area.focus();
  };
  reset.addEventListener('click', () => loadExample(exampleIndex));
  nextExample.addEventListener('click', () => loadExample(exampleIndex + 1));
  clearObjects.addEventListener('click', () => {
    runtime.objects.clear();
    statusLine.textContent = '置いた物を消しました';
    status('置いた物を消しました');
    invalidate();
  });
  // スマホで記号を打つのが大変なので、よく使う行をカーソル位置へ挿入できる。
  const snippets = document.createElement('div');
  Object.assign(snippets.style, { display: 'flex', gap: '6px', flexWrap: 'nowrap', overflowX: 'auto', overflowY: 'hidden', flex: '0 0 auto', maxWidth: '100%', paddingBottom: '3px', touchAction: 'pan-x' });
  for (const [label, text] of [
    ['歩く', 'await avatar.walk(1);\n'],
    ['回る', 'await avatar.turn(90);\n'],
    ['箱', "objects.box({ x: 0, y: 0.5, z: -2 });\n"],
    ['球', "objects.sphere({ x: 0, y: 0.5, z: -2 });\n"],
    ['円柱', "objects.cylinder({ x: 0, y: 0.5, z: -2 });\n"],
    ['円すい', "objects.cone({ x: 0, y: 0.5, z: -2 });\n"],
    ['ドーナツ', "objects.torus({ x: 0, y: 0.8, z: -2 });\n"],
    ['待つ', 'await wait(0.5);\n'],
    ['表示', "console.log('');\n"],
    ['アニメ', "const orb = objects.sphere({ x: 0, y: 1, z: -3 });\nawait orb.animate({ position: { x: 2, y: 1, z: -3 }, rotation: { y: 360 }, scale: 1.5 }, { duration: 2, easing: 'easeInOut' });\n"],
    ['キー入力', "if (await input.isKeyDown('Space')) console.log('Space!');\n"],
    ['UIパネル', "const panel = ui.panel({ title: 'マイゲーム' });\nawait panel.text('スコア: 0');\nawait panel.button('スタート', () => console.log('ゲーム開始！'));\n"],
    ['物理', "const ball = objects.sphere({ x: 0, y: 3, z: -3 });\nball.physics({ mass: 1, restitution: 0.7, friction: 0.3 });\nball.applyImpulse({ x: 1, y: 3, z: 0 });\n"],
    ['本体API', "const portal = metaroom.plugins.get('portal');\nconsole.log(await portal.area());\n"]
  ]) {
    const chip = makeButton(label, 'rgba(23, 107, 99, 0.35)');
    chip.style.flex = '0 0 auto';
    chip.style.padding = '5px 10px';
    chip.style.fontSize = '12px';
    chip.addEventListener('pointerdown', event => event.stopPropagation());
    chip.addEventListener('click', (event) => {
      event.stopPropagation();
      const at = area.selectionStart ?? area.value.length;
      area.setRangeText(text, at, area.selectionEnd ?? at, 'end');
      syncDraft();
      refreshEditorDecorations();
      area.focus();
    });
    snippets.append(chip);
  }
  editor.append(toolbar, codeSurface, signatureHelp, completionList, snippets, statusLine, output);
  // モバイルでは実行ボタンを常にコード欄の上に表示する。
  area.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.code === 'Space') {
      event.preventDefault();
      showCompletions(true);
      return;
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      execute.click();
      return;
    }
    if (event.key === 'ArrowDown' && completionList.style.display !== 'none') {
      event.preventDefault();
      completionList.querySelector('button')?.focus();
      return;
    }
    if (applyCodeLabEditorKey(area, event)) {
      syncDraft();
      refreshEditorDecorations();
      showCompletions();
    }
  });

  const status = () => hologram.setContent({ padding: 0.012, gap: 0, elements: [
    { type: 'html', element: editor, safety: false, interactive: true, height: 0.976 }
  ]});
  async function run() {
    if (challengeJudgeTimer !== null) clearTimeout(challengeJudgeTimer);
    challengeJudgeTimer = null;
    if (runtime.running) runtime.stop();
    draft.code = area.value;
    execute.disabled = false;
    execute.textContent = '■ 停止';
    execute.style.background = '#70452c';
    execute.setAttribute('aria-label', '実行を停止');
    output.textContent = '実行ログ\n';
    statusLine.textContent = '実行中…';
    status();
    if (challengeIndex >= 0) runtime.objects.clear();
    const error = await runtime.run(draft.code, { onLog: ({ level, text }) => {
      const prefix = level === 'log' || level === 'info' ? '' : '[' + level.toUpperCase() + '] ';
      const lines = (output.textContent + prefix + text + '\n').split('\n');
      output.textContent = lines.slice(-31).join('\n');
      output.scrollTop = output.scrollHeight;
    }});
    const line = getCodeLabErrorLine(error);
    const message = error
      ? (error.message === 'Execution stopped' ? '停止しました'
        : 'エラー' + (line ? ' (' + line + '行目)' : '') + ': ' + String(error.message || error).slice(0, 80))
      : '実行完了' + (runtime.objectCount ? '（物 ' + runtime.objectCount + '個）' : '');
    execute.disabled = false;
    execute.textContent = '▶ 実行';
    execute.style.background = '#176b63';
    execute.setAttribute('aria-label', '実行');
    statusLine.textContent = message;
    if (error && error.message !== 'Execution stopped') {
      const detail = String(error.stack || error.message || error).split('\n').slice(0, 3).join('\n');
      output.textContent = (output.textContent + '\n' + detail).slice(-2400);
    }
    status(message);
    if (!error && challengeIndex >= 0) {
      statusLine.textContent = '物が落ち着くのを待って判定します…';
      const judgedChallenge = challengeIndex;
      challengeJudgeTimer = setTimeout(() => {
        challengeJudgeTimer = null;
        if (!runtime.running && challengeIndex === judgedChallenge) judge();
      }, 1600);
    }
    return error;
  }
  function stop() {
    runtime.stop();
    execute.disabled = false;
    execute.textContent = '▶ 実行';
    execute.style.background = '#176b63';
    execute.setAttribute('aria-label', '実行');
    statusLine.textContent = '停止しました';
    status();
  }
  execute.addEventListener('click', () => {
    if (runtime.running) stop();
    else run();
  });

  refreshEditorDecorations();
  status();
  return {
    hologram, docsHologram, runtime,
    dispose() {
      if (challengeJudgeTimer !== null) clearTimeout(challengeJudgeTimer);
      challengeJudgeTimer = null;
      offMultiplayer?.();
      runtime.dispose();
      hologram.dispose();
      docsHologram.dispose();
      group.remove(sandbox);
      sandbox.traverse(object => {
        object.geometry?.dispose?.();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) material?.dispose?.();
      });
      editor.remove();
      docs.remove();
    }
  };
}
