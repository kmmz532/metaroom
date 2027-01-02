import * as THREE from 'three';
import { EntityObject } from 'metaroom/world/entity/entity-object.js';
import { roomPoint } from './layout.js';
import { createQuestSound } from './quest-sound.js';

// Modular sandbox quest: the board north-east of the workbench
// asks for a shape built from all eight blocks on the 5x3 grid
// (a shelf, a gate, a ring, then less symmetric shapes). Select
// a block, move it with the labelled controls, and press the
// gold CHECK button when the shape stands; the blocks turn gold
// and the next shape is asked. The blocks themselves are this
// entity, shared by everyone, so a shape built together is the
// same on every screen (it used to be local to each visitor, so
// two people at the bench saw two different arrangements and
// there was nothing to aim for). Which block a visitor has
// selected stays local: it is their cursor, not the bench.
export const SANDBOX_CELEBRATE_SECONDS = 8;
export const SANDBOX_COLORS = 6;

// Asked shapes, one row per grid row (north to south), X where
// a block must stand. Every shape uses all eight blocks, so the
// count of blocks on asked cells reaching eight is exactly the
// shape. Consecutive shapes differ in at least two cells, so
// the shape that just cleared can never clear the next round
// by pressing CHECK again; the first shape is the starting
// shelf shifted one column east, so it is not already standing.
const SANDBOX_PATTERNS = [
  ['.XXXX', '.XXXX', '.....'],
  ['X...X', 'X...X', 'XXXX.'],
  ['.XXX.', 'X...X', '.XXX.'],
  ['XX...', '.XXXX', '...XX'],
  ['XX..X', '.XXX.', 'X...X'],
  ['XXXXX', 'X....', 'XX...'],
  ['X.X.X', 'X.X.X', 'X.X..'],
  ['..X..', '.XXX.', 'XXXX.']
];

export function sandboxTarget(round) {
  const rows = SANDBOX_PATTERNS[round % SANDBOX_PATTERNS.length];
  const cells = [];
  rows.forEach((row, gz) => {
    [...row].forEach((cell, gx) => {
      if (cell === 'X') cells.push([gx - 2, gz - 1]);
    });
  });
  return cells;
}

// How many of the eight blocks already stand on an asked cell,
// for the count on the board.
export function sandboxMatched(state) {
  const asked = new Set(sandboxTarget(state.round)
    .map(([gx, gz]) => gx + ',' + gz));
  return state.pieces
    .filter(([gx, gz]) => asked.has(gx + ',' + gz)).length;
}

export function sandboxMatches(state) {
  return sandboxMatched(state) === state.pieces.length;
}

// Starting shelf: two rows of four on the west side. Each piece
// is [gx, gz, colour, quarter turns].
export function sandboxInitialPieces() {
  const initial = [
    [-2, -1], [-1, -1], [0, -1], [1, -1],
    [-2, 0], [-1, 0], [0, 0], [1, 0]
  ];
  return initial.map(([gx, gz], i) => [gx, gz, i % SANDBOX_COLORS, 0]);
}

// One shared bench operation. 'move' steps one block to a free
// neighbouring cell, 'turn' and 'color' restyle it, 'reset'
// restores the starting shelf, 'press' judges the shape at the
// gold CHECK button. Returns true only on a clear. Refused
// moves (off the grid, into another block, not one step) change
// nothing, so the block stays where the visitor sees it.
export function applySandboxAction(state, action, now, value) {
  const piece = value?.piece;
  const validPiece = Number.isInteger(piece) &&
    piece >= 0 && piece < state.pieces.length;
  if (action === 'move') {
    if (!validPiece) return false;
    const { dx, dz } = value;
    if (!Number.isInteger(dx) || !Number.isInteger(dz) ||
      Math.abs(dx) + Math.abs(dz) !== 1) return false;
    const [gx, gz] = state.pieces[piece];
    const nx = gx + dx, nz = gz + dz;
    if (nx < -2 || nx > 2 || nz < -1 || nz > 1) return false;
    if (state.pieces.some(([ox, oz], i) =>
      i !== piece && ox === nx && oz === nz)) return false;
    // Shared diffs need a replaced array, not in-place mutation.
    state.pieces = state.pieces.map((old, i) =>
      i === piece ? [nx, nz, old[2], old[3]] : old);
    return false;
  }
  if (action === 'turn' || action === 'color') {
    if (!validPiece) return false;
    state.pieces = state.pieces.map((old, i) => {
      if (i !== piece) return old;
      return action === 'turn'
        ? [old[0], old[1], old[2], (old[3] + 1) % 4]
        : [old[0], old[1], (old[2] + 1) % SANDBOX_COLORS, old[3]];
    });
    return false;
  }
  if (action === 'reset') {
    state.pieces = sandboxInitialPieces();
    return false;
  }
  if (action !== 'press') return false;
  if (!sandboxMatches(state)) {
    state.misses++;
    state.lastMissAt = now;
    return false;
  }
  state.clears++;
  state.round++;
  state.celebrateUntil = now + SANDBOX_CELEBRATE_SECONDS;
  return true;
}

const pieceValue = value => Number.isInteger(value?.piece);
export class SandboxQuest extends EntityObject {
  static state = { pieces: sandboxInitialPieces(), round: 0,
    clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  static actions = {
    move: { accepts: value => pieceValue(value) &&
      Number.isInteger(value.dx) && Number.isInteger(value.dz),
      reach: Infinity },
    turn: { accepts: pieceValue, reach: Infinity },
    color: { accepts: pieceValue, reach: Infinity },
    reset: { reach: Infinity },
    press: { reach: Infinity }
  };
  move(_player, value) {
    applySandboxAction(this.state, 'move', this.world.time, value);
  }
  turn(_player, value) {
    applySandboxAction(this.state, 'turn', this.world.time, value);
  }
  color(_player, value) {
    applySandboxAction(this.state, 'color', this.world.time, value);
  }
  reset() {
    applySandboxAction(this.state, 'reset', this.world.time);
  }
  press() { applySandboxAction(this.state, 'press', this.world.time); }
}

export function installModularSandbox({ x, z, group, box, material, canvasTexture, exhibit, hooks, colliders, wood, frame, text, entities, host, isNearby = () => true }) {
  const room = roomPoint('D');
  const cx = x + room.x;
  const cz = z + room.z;
  const tableY = 0.82;
  const grid = 0.56;
  const colors = [0x65c7d0, 0xf2b45f, 0xb49be8, 0x83bd82, 0xe58c91, 0xd7d9dc];
  const materials = colors.map(color => material(color));
  const goldMaterial = material(0xffd95e);

  const quest = new SandboxQuest();
  const local = { pieces: sandboxInitialPieces(), round: 0,
    clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  let placed = false;
  const state = () => placed ? quest.state : local;
  const now = () => placed ? quest.world.time
    : performance.now() / 1000;
  const celebrating = () => now() < state().celebrateUntil;
  const missed = () => now() - state().lastMissAt < 1.2;
  const sound = createQuestSound(host, {
    at: [cx, 1.2, cz],
    nearby: () => group.visible && isNearby({ x: cx, z: cz })
  });
  let sync = () => {};
  const perform = (action, value) => {
    if (action === 'press') sound.press();
    if (placed) { entities.perform(quest, action, value); return; }
    applySandboxAction(local, action, now(), value);
    sync();
  };

  // Workbench
  box(room.x, 0.34, room.z, 3.9, 0.68, 2.9, wood);
  box(room.x, tableY, room.z, 4.05, 0.16, 3.05, material(0x344b55));
  for (const dx of [-1.72, 1.72]) {
    for (const dz of [-1.22, 1.22]) {
      box(room.x + dx, 0.39, room.z + dz, 0.16, 0.78, 0.16, frame);
    }
  }
  colliders.push({
    minX: cx - 1.95, maxX: cx + 1.95,
    minZ: cz - 1.52, maxZ: cz + 1.52,
    topY: tableY + 0.08
  });

  // Snap grid
  const gridLines = new THREE.Group();
  gridLines.position.set(cx, tableY + 0.085, cz);
  group.add(gridLines);
  const gridMaterial = new THREE.LineBasicMaterial({ color: 0x66818a, transparent: true, opacity: 0.55 });
  const gridPoints = [];
  for (let i = -2; i <= 2; i++) {
    const p = i * grid;
    gridPoints.push(-1.42, 0, p, 1.42, 0, p);
    gridPoints.push(p, 0, -0.86, p, 0, 0.86);
  }
  const gridGeometry = new THREE.BufferGeometry();
  gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridPoints, 3));
  gridLines.add(new THREE.LineSegments(gridGeometry, gridMaterial));

  // Eight independently selectable modules. Their places, colours
  // and turns come from the shared state in sync(); only the
  // selection marker below is this visitor's own.
  const pieces = [];
  for (let i = 0; i < 8; i++) {
    const piece = new THREE.Group();
    piece.position.set(cx, tableY + 0.08, cz);
    group.add(piece);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.46), materials[i % materials.length]);
    body.position.y = 0.17;
    body.castShadow = true;
    body.receiveShadow = true;
    piece.add(body);
    const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.08, 12), materials[i % materials.length]);
    stud.position.y = 0.38;
    piece.add(stud);
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.025, 0.48),
      new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.28 }));
    seam.position.y = 0.17;
    piece.add(seam);
    pieces.push({ group: piece, body, stud });
  }

  let selected = 0;
  const selection = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.5, 0.55),
    new THREE.MeshBasicMaterial({ color: 0xffdf70, wireframe: true })
  );
  group.add(selection);
  const marker = new THREE.Mesh(
    new THREE.ConeGeometry(0.09, 0.2, 4),
    new THREE.MeshBasicMaterial({ color: 0xffdf70 })
  );
  marker.rotation.x = Math.PI;
  group.add(marker);

  const updateSelection = () => {
    const piece = pieces[selected];
    selection.position.copy(piece.group.position);
    selection.position.y += 0.2;
    marker.position.set(piece.group.position.x, piece.group.position.y + 0.57, piece.group.position.z);
  };

  // Quest board north-east of the bench, facing the visitors who
  // work from the south side; the miniature is the asked shape
  // seen from above, north at the top and west at the left, the
  // same way the grid lies on the bench.
  const boardGroup = new THREE.Group();
  boardGroup.position.set(cx + 2.9, 0, cz - 2.05);
  boardGroup.rotation.y = -0.35;
  group.add(boardGroup);
  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.045, 0.95, 10), frame);
  post.position.set(0, 0.48, -0.05);
  boardGroup.add(post);
  const backing = new THREE.Mesh(
    new THREE.BoxGeometry(1.02, 1.22, 0.06), frame);
  backing.position.y = 1.3;
  boardGroup.add(backing);
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 416;
  boardCanvas.height = 512;
  const bctx = boardCanvas.getContext('2d',
    { willReadFrequently: true });
  const boardTexture = new THREE.CanvasTexture(boardCanvas);
  boardTexture.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 1.15),
    new THREE.MeshBasicMaterial({ map: boardTexture }));
  board.position.set(0, 1.3, 0.035);
  boardGroup.add(board);
  colliders.push({ minX: cx + 2.55, maxX: cx + 3.25,
    minZ: cz - 2.4, maxZ: cz - 1.7, topY: 1.91 });
  const drawBoard = () => {
    const current = state();
    const asked = new Set(sandboxTarget(current.round)
      .map(([gx, gz]) => gx + ',' + gz));
    const standing = new Set(current.pieces
      .map(([gx, gz]) => gx + ',' + gz));
    bctx.fillStyle = 'rgba(18, 36, 44, 0.96)';
    bctx.fillRect(0, 0, 416, 512);
    bctx.strokeStyle = celebrating() ? '#ffd95e' : '#75d9e8';
    bctx.lineWidth = 6;
    bctx.strokeRect(8, 8, 400, 496);
    bctx.textAlign = 'center';
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 30px sans-serif';
    bctx.fillText(text('sandboxBoard.title'), 208, 56, 380);
    bctx.font = '28px sans-serif';
    bctx.fillStyle = '#cde8f0';
    bctx.fillText(text('sandboxBoard.pattern.' +
      (current.round % SANDBOX_PATTERNS.length + 1)), 208, 104, 380);
    // Miniature of the grid: asked cells are filled, a block
    // standing on one turns its cell gold, and a block standing
    // elsewhere shows as a pale dot that still has to move.
    for (let gz = -1; gz <= 1; gz++) {
      for (let gx = -2; gx <= 2; gx++) {
        const px = 208 + gx * 64, py = 218 + gz * 64;
        const key = gx + ',' + gz;
        bctx.fillStyle = asked.has(key)
          ? (standing.has(key) ? '#ffd95e' : '#2e7d8c')
          : '#1d3038';
        bctx.fillRect(px - 28, py - 28, 56, 56);
        if (standing.has(key) && !asked.has(key)) {
          bctx.fillStyle = '#e8f4f6';
          bctx.beginPath();
          bctx.arc(px, py, 11, 0, Math.PI * 2);
          bctx.fill();
        }
      }
    }
    bctx.font = '26px sans-serif';
    bctx.fillStyle = '#cde8f0';
    bctx.fillText(text('sandboxBoard.progress',
      { round: current.round + 1, clears: current.clears,
        matched: sandboxMatched(current) }), 208, 372, 380);
    bctx.font = 'bold 23px sans-serif';
    bctx.fillStyle = celebrating() ? '#ffd95e'
      : missed() ? '#ff9a8a' : '#ffe0b2';
    bctx.fillText(celebrating() ? text('sandboxBoard.cleared')
      : missed() ? text('sandboxBoard.missed')
        : text('sandboxBoard.hint'), 208, 446, 380);
    boardTexture.needsUpdate = true;
  };

  // A short instruction is printed on the front of the workbench.
  const instructionTexture = canvasTexture(1024, 128, (ctx, w, h) => {
    ctx.fillStyle = '#20313b';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#75d9e8';
    ctx.lineWidth = 8;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 43px sans-serif';
    ctx.fillText('SELECT: interact with a block   ·   EDIT: use the labelled controls', w / 2, h / 2);
  });
  const instructionBacking = new THREE.Mesh(new THREE.BoxGeometry(3.55, 0.3, 0.06), frame);
  instructionBacking.position.set(cx, 0.48, cz + 1.49);
  group.add(instructionBacking);
  const instruction = new THREE.Mesh(new THREE.PlaneGeometry(3.48, 0.24),
    new THREE.MeshBasicMaterial({ map: instructionTexture }));
  instruction.position.set(cx, 0.48, cz + 1.525);
  group.add(instruction);

  // Larger, labelled controls. Their spacing makes each action
  // easy to approach; the gold CHECK at the east end judges the
  // shape on the board.
  const checkMaterial = new THREE.MeshBasicMaterial({ color: 0xf5dc75 });
  const controls = [
    ['left', 'LEFT', () => perform('move', { piece: selected, dx: -1, dz: 0 })],
    ['right', 'RIGHT', () => perform('move', { piece: selected, dx: 1, dz: 0 })],
    ['back', 'BACK', () => perform('move', { piece: selected, dx: 0, dz: -1 })],
    ['front', 'FRONT', () => perform('move', { piece: selected, dx: 0, dz: 1 })],
    ['rotate', 'TURN', () => perform('turn', { piece: selected })],
    ['color', 'COLOR', () => perform('color', { piece: selected })],
    ['reset', 'RESET', () => { selected = 0; perform('reset'); }],
    ['check', 'CHECK', () => perform('press')]
  ];
  controls.forEach(([id, label, run], i) => {
    const dx = -1.61 + i * 0.46;
    const buttonMaterial = id === 'check' ? checkMaterial
      : material(id === 'reset' ? 0xe58c91 : 0x75d9e8);
    const button = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.1, 20), buttonMaterial);
    button.position.set(cx + dx, tableY + 0.13, cz + 1.02);
    group.add(button);

    const labelTexture = canvasTexture(256, 96, (ctx, w, h) => {
      ctx.fillStyle = '#20313b';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = id === 'check' ? '#ffd95e' : '#75d9e8';
      ctx.lineWidth = 7;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 43px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, w / 2, h / 2);
    });
    const labelPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.43, 0.16),
      new THREE.MeshBasicMaterial({ map: labelTexture }));
    labelPlate.position.set(cx + dx, tableY + 0.23, cz + 1.34);
    group.add(labelPlate);

    exhibit('ai-test-modular-sandbox-' + id, () => ({
      target: { x: cx + dx, z: cz + 1.75 },
      reach: 0.85,
      name: id === 'check' ? text('sandbox.lamp')
        : 'Modular Sandbox · ' + label,
      verb: id === 'check' ? text('sandbox.lamp.verb') : label,
      run
    }));
  });

  // Interact with the front edge of a module to select it directly.
  pieces.forEach((piece, index) => {
    exhibit('ai-test-modular-sandbox-module-' + (index + 1), () => ({
      target: { x: piece.group.position.x, z: piece.group.position.z + 0.25 },
      reach: 2.1,
      name: 'Module ' + (index + 1),
      verb: selected === index ? 'Selected' : 'Select',
      run: () => { selected = index; updateSelection(); }
    }));
  });

  // Creator plaque
  const plaqueTexture = canvasTexture(768, 192, (ctx, w, h) => {
    ctx.fillStyle = '#f4ead5';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#79583e';
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#4b3829';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText('CREATED BY', w / 2, 62);
    ctx.font = 'bold 52px sans-serif';
    ctx.fillText('plamo-3.1-prime', w / 2, 132);
  });
  const plaque = new THREE.Group();
  const backing2 = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.42, 0.06), wood);
  plaque.add(backing2);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.58, 0.35),
    new THREE.MeshBasicMaterial({ map: plaqueTexture }));
  face.position.z = 0.035;
  plaque.add(face);
  plaque.position.set(cx, 1.55, cz + 1.56);
  group.add(plaque);

  let shownCelebrating = false;
  let shownMissed = false;
  sync = () => {
    const current = state();
    sound.watch(current.clears, current.misses);
    shownCelebrating = celebrating();
    shownMissed = missed();
    current.pieces.forEach(([gx, gz, color, turn], i) => {
      const piece = pieces[i];
      piece.group.position.set(cx + gx * grid, tableY + 0.08, cz + gz * grid);
      piece.group.rotation.y = turn * Math.PI / 2;
      const mat = shownCelebrating ? goldMaterial : materials[color];
      piece.body.material = mat;
      piece.stud.material = mat;
    });
    checkMaterial.color.setHex(shownCelebrating ? 0xffd95e
      : shownMissed ? 0xe03a2f : 0xf5dc75);
    updateSelection();
    drawBoard();
  };
  if (entities) {
    entities.place('ai-test-room.sandbox-quest', quest, {
      prompts: false, onChange: () => sync()
    });
    placed = true;
  }
  sync();

  const sandboxPosition = { x: cx, z: cz };
  const sandboxActive = () => group.visible && isNearby(sandboxPosition);
  hooks.on('frame', dt => {
    if (celebrating() !== shownCelebrating ||
      missed() !== shownMissed) sync();
    selection.rotation.y += dt * 0.45;
    marker.position.y = pieces[selected].group.position.y + 0.57 + Math.sin(performance.now() * 0.003) * 0.025;
  }, { active: sandboxActive });
}
