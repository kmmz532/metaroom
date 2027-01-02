import * as THREE from 'three';
import { EntityObject } from 'metaroom/world/entity/entity-object.js';
import { roomPoint } from './layout.js';
import { createQuestSound } from './quest-sound.js';
import { woodTexture } from './texture-utils.js';
import { aiRoomBounds, playerNear, registerAiGame } from './ai-game-presence.js';

// Reaction Table: a Gray-Scott reaction-diffusion field painted onto a small table top.
// Visitors drop ink to seed a new pattern, or switch the feed/kill regime to change how it grows.
// The simulation, ripples and sound only run while room E is visible.
//
// Multiplayer: ink drops and regime changes are sent to everyone and applied on each client.
// The host also sends a full snapshot of the field every few seconds, so the clients' patterns
// stay close even though each client's simulation runs on its own clock.
// The AI (when enabled) drops ink and changes the regime on the host.
//
// Quest: the board west of the table asks for a regime and how
// much of the surface the ink should cover. Grow that pattern
// (switching regime usually stills a dense field, so ink has to
// be dropped again) and press the gold button on the table's
// north-east corner; the button turns gold and the next pattern
// is asked. Rounds and clears are this entity, shared by
// everyone. The field itself keeps its own sync above, so the
// press carries the regime and coverage the presser measured;
// neighbouring screens agree closely because the host snapshots
// the field. Consecutive rounds always ask for a different
// regime, so the pattern that just cleared cannot clear the
// next round by pressing again, and the first round asks for
// Maze while the table starts on Spots.
export const REACTION_CELEBRATE_SECONDS = 8;
// [regime, lowest coverage %, highest coverage %]. Coverage is
// the share of cells whose ink is clearly visible (b > 0.15),
// measured from the simulation: Spots settles near 16-22%,
// Coral near 59%, Maze near 51-54%, and Waves lets the field
// go calm at 0%. The second cycle asks for narrower bands.
const REACTION_TARGETS = [
  [2, 38, 68], [1, 42, 72], [3, 0, 4], [0, 8, 28],
  [2, 44, 62], [1, 50, 68], [3, 0, 2], [0, 12, 24]
];

export function reactionTarget(round) {
  const index = round < 4 ? round : 4 + (round - 4) % 4;
  const [regime, low, high] = REACTION_TARGETS[index];
  return { regime, low, high };
}

export function reactionMatches(state, value) {
  const target = reactionTarget(state.round);
  return value?.regime === target.regime &&
    Number.isInteger(value?.cover) &&
    value.cover >= target.low && value.cover <= target.high;
}

// The one shared quest operation: judge the measured pattern at
// the gold button. Returns true only on a clear.
export function applyReactionQuestAction(state, now, value) {
  if (!reactionMatches(state, value)) {
    state.misses++;
    state.lastMissAt = now;
    return false;
  }
  state.clears++;
  state.round++;
  state.celebrateUntil = now + REACTION_CELEBRATE_SECONDS;
  return true;
}

export class ReactionQuest extends EntityObject {
  static state = { round: 0, clears: 0, misses: 0,
    lastMissAt: -999, celebrateUntil: 0 };
  static actions = {
    press: { accepts: value => Number.isInteger(value?.regime) &&
      value.regime >= 0 && value.regime < REGIMES.length &&
      Number.isInteger(value?.cover) &&
      value.cover >= 0 && value.cover <= 100, reach: Infinity }
  };
  press(_player, value) {
    applyReactionQuestAction(this.state, this.world.time, value);
  }
}
const SIZE = 96;
const STEPS_PER_SECOND = 360;
const STEP_DT = 0.2;
const MAX_FRAME_STEPS = 24;
const DIFFUSION_A = 1.0;
const DIFFUSION_B = 0.5;
const REGIMES = [
  { name: 'Spots', feed: 0.0367, kill: 0.0649 },
  { name: 'Coral', feed: 0.0545, kill: 0.062 },
  { name: 'Maze', feed: 0.029, kill: 0.057 },
  { name: 'Waves', feed: 0.014, kill: 0.054 },
];
// Deep navy -> teal -> amber, sampled into a 256-entry lookup table.
const PALETTE = [[0x0b, 0x1d, 0x2e], [0x1f, 0x7a, 0x8c], [0xf6, 0xc8, 0x6b]];
const LUT = Array.from({ length: 256 }, (_, i) => {
  const t = i / 255 * (PALETTE.length - 1);
  const k = Math.min(Math.floor(t), PALETTE.length - 2);
  const f = t - k;
  return PALETTE[k].map((c, j) => Math.round(c + (PALETTE[k + 1][j] - c) * f));
});
// Pentatonic notes, so any combination of chirps stays consonant.
const NOTES = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25];
const RIPPLE_LIFE = 1.6;
const SNAPSHOT_EVERY = 15;
const AI_ACT_EVERY = [7, 11];

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

// Sound is created on the first interaction, because browsers only allow audio after a user gesture.
function createSound() {
  let ctx = null, master = null, drone = [], resumePending = false;
  const ensure = () => {
    if (ctx) return ctx;
    if (typeof globalThis.AudioContext !== 'function') return null;
    ctx = new globalThis.AudioContext();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    drone = [110, 165].map((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      gain.gain.value = i === 0 ? 0.05 : 0.02;
      osc.connect(gain).connect(master);
      osc.start();
      return osc;
    });
    return ctx;
  };
  const tone = (freq, delay = 0, length = 0.45) => {
    const c = ensure();
    if (!c) return;
    const t = c.currentTime + delay;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.5, t + length * 0.6);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + length + 0.05);
  };
  return {
    // Ink drop: one chirp, with a quieter echo a fifth above.
    ink: () => {
      const note = NOTES[Math.floor(Math.random() * NOTES.length)];
      tone(note);
      tone(note * 1.5, 0.12, 0.6);
    },
    // Regime change: a short rising arpeggio.
    regime: () => {
      [0, 0.09, 0.18, 0.27].forEach((step, i) => tone(NOTES[i + 1], step, 0.5));
    },
    // Called every frame: fades the drone in while visible and pitches it by how much ink is spread.
    update(visible, spread) {
      if (!ctx) return;
      if (!visible) {
        // The frame hook runs once after the room is hidden; suspend the idle drone
        // instead of keeping two oscillators and an AudioContext running in the background.
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setValueAtTime(0, ctx.currentTime);
        if (ctx.state === 'running') ctx.suspend().catch(() => {});
        return;
      }
      if (ctx.state === 'suspended' && !resumePending) {
        resumePending = true;
        ctx.resume().catch(() => {}).finally(() => { resumePending = false; });
      }
      const now = ctx.currentTime;
      master.gain.setTargetAtTime(0.5, now, 0.4);
      drone.forEach((osc, i) => osc.frequency.setTargetAtTime((i === 0 ? 110 : 165) * (1 + spread * 0.08), now, 0.5));
    },
  };
}

export function installReactionTable({ host, x, z, group, box, material, wood, frame, exhibit, hooks, partitions, colliders, localPlayer, text, entities, isNearby = () => true }) {
  const mp = () => host.plugins.get('multiplayer');
  const ai = () => host.plugins.get('ai-companion');
  const connected = () => mp()?.isConnected?.() === true;
  const isHost = () => !connected() || mp().isHost();
  const aiActive = () => ai()?.isEnabled?.() === true && ai()?.isAuto?.() === true;
  const fromPeer = id => connected() && (id === mp().hostId() || mp().members().includes(id));

  // Table sits in the west part of room E, away from the stage in the corner.
  const table = roomPoint('E', -1.5, -1.5);
  const top = { w: 2.2, d: 1.4, y: 0.88 };
  const topMat = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.6 });
  box(table.x, top.y, table.z, top.w, 0.08, top.d, topMat);
  for (const dx of [-0.95, 0.95]) {
    for (const dz of [-0.55, 0.55]) box(table.x + dx, 0.44, table.z + dz, 0.1, 0.88, 0.1, wood);
  }
  const rim = material(0x3b2a1d);
  box(table.x, top.y - 0.06, table.z, top.w + 0.08, 0.04, top.d + 0.08, rim);

  // The painted surface: one texel per simulation cell, scaled up with linear filtering.
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const image = ctx.createImageData(SIZE, SIZE);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;

  // Simulation state (double-buffered).
  let a = new Float32Array(SIZE * SIZE).fill(1);
  let b = new Float32Array(SIZE * SIZE);
  let nextA = new Float32Array(SIZE * SIZE);
  let nextB = new Float32Array(SIZE * SIZE);
  let regime = 0;
  let spread = 0;
  let cover = 0; // Percent of cells with clearly visible ink.
  let paused = false;
  let checkpoint = null;

  const seed = (cx, cy, radius, strength = null) => {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const i = ((cy + dy + SIZE) % SIZE) * SIZE + ((cx + dx + SIZE) % SIZE);
        a[i] = 0.5;
        b[i] = strength ?? (0.25 + Math.random() * 0.25);
      }
    }
  };
  const randomSpot = () => ({ cx: Math.floor(Math.random() * SIZE), cy: Math.floor(Math.random() * SIZE) });
  // Mirror the ink across the centre to create a bilateral composition.
  const mirrorSpot = (cx, cy) => ({ cx: SIZE - 1 - cx, cy });
  for (let i = 0; i < 3; i++) {
    const { cx, cy } = randomSpot();
    seed(cx, cy, 3 + Math.floor(Math.random() * 3));
  }

  const step = () => {
    const { feed, kill } = REGIMES[regime];
    for (let y = 0; y < SIZE; y++) {
      const ym = ((y - 1 + SIZE) % SIZE) * SIZE;
      const yp = ((y + 1) % SIZE) * SIZE;
      const row = y * SIZE;
      for (let col = 0; col < SIZE; col++) {
        const xm = (col - 1 + SIZE) % SIZE;
        const xp = (col + 1) % SIZE;
        const i = row + col;
        const av = a[i], bv = b[i];
        const lapA = a[ym + col] + a[yp + col] + a[row + xm] + a[row + xp] - 4 * av;
        const lapB = b[ym + col] + b[yp + col] + b[row + xm] + b[row + xp] - 4 * bv;
        const reaction = av * bv * bv;
        nextA[i] = clamp01(av + STEP_DT * (DIFFUSION_A * lapA - reaction + feed * (1 - av)));
        nextB[i] = clamp01(bv + STEP_DT * (DIFFUSION_B * lapB + reaction - (kill + feed) * bv));
      }
    }
    [a, nextA] = [nextA, a];
    [b, nextB] = [nextB, b];
  };

  const paint = () => {
    const data = image.data;
    let sum = 0;
    let covered = 0;
    for (let i = 0; i < SIZE * SIZE; i++) {
      const v = b[i];
      sum += v;
      if (v > 0.15) covered++;
      const [r, g, bl] = LUT[Math.min(255, Math.floor(clamp01(v * 2.2) * 255))];
      const p = i * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = bl;
      data[p + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    texture.needsUpdate = true;
    spread = sum / (SIZE * SIZE);
    cover = Math.round(covered / (SIZE * SIZE) * 100);
  };

  // Snapshot: both fields, one byte per cell each, base64 encoded.
  const encodeField = () => {
    const bytes = new Uint8Array(SIZE * SIZE * 2);
    for (let i = 0; i < SIZE * SIZE; i++) {
      bytes[i] = Math.round(a[i] * 255);
      bytes[i + SIZE * SIZE] = Math.round(b[i] * 255);
    }
    let binary = '';
    for (let k = 0; k < bytes.length; k += 8192) binary += String.fromCharCode(...bytes.subarray(k, k + 8192));
    return btoa(binary);
  };
  const applyField = encoded => {
    if (encoded.length !== Math.ceil(SIZE * SIZE * 2 / 3) * 4) return false;
    let binary;
    try { binary = atob(encoded); } catch { return false; }
    if (binary.length !== SIZE * SIZE * 2) return false;
    for (let i = 0; i < SIZE * SIZE; i++) {
      a[i] = binary.charCodeAt(i) / 255;
      b[i] = binary.charCodeAt(i + SIZE * SIZE) / 255;
    }
    paint();
    return true;
  };

  // Ripples: a ring expands from the drop point and fades out. They are drawn on top of the surface.
  const ripples = [];
  const surfaceW = top.w - 0.2, surfaceD = top.d - 0.2;
  const spawnRipple = (cx, cy) => {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1, 40),
      new THREE.MeshBasicMaterial({ color: 0xf6c86b, transparent: true, opacity: 0.9, depthWrite: false })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x + table.x + (cx / SIZE - 0.5) * surfaceW, top.y + 0.06, z + table.z + (cy / SIZE - 0.5) * surfaceD);
    mesh.scale.setScalar(0.01);
    group.add(mesh);
    ripples.push({ mesh, age: 0 });
  };
  const updateRipples = dt => {
    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i];
      r.age += dt;
      const t = r.age / RIPPLE_LIFE;
      if (t >= 1) {
        group.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mesh.material.dispose();
        ripples.splice(i, 1);
        continue;
      }
      r.mesh.scale.setScalar(0.05 + t * 0.4);
      r.mesh.material.opacity = 0.9 * (1 - t);
    }
  };

  // Nameplate on the north edge, credited to the model that wrote this exhibit.
  const plateCanvas = document.createElement('canvas');
  plateCanvas.width = 512;
  plateCanvas.height = 160;
  const pctx = plateCanvas.getContext('2d', { willReadFrequently: true });
  const plateTexture = new THREE.CanvasTexture(plateCanvas);
  // Redrawn whenever the regime changes, so the plate always names the current pattern.
  const drawPlate = () => {
    pctx.fillStyle = 'rgba(20, 24, 32, 0.9)';
    pctx.fillRect(0, 0, 512, 160);
    pctx.strokeStyle = '#f6c86b';
    pctx.lineWidth = 6;
    pctx.strokeRect(8, 8, 496, 144);
    pctx.textAlign = 'center';
    pctx.fillStyle = '#ffffff';
    pctx.font = 'bold 36px sans-serif';
    pctx.fillText('Reaction Table', 256, 62);
    pctx.fillStyle = '#f6c86b';
    pctx.font = '24px sans-serif';
    pctx.fillText(`${REGIMES[regime].name} · ${paused ? 'Paused' : 'Growing'}`, 256, 102);
    pctx.fillText('by Claude Haiku 5.5', 256, 136);
    if (checkpoint && isHost()) {
      pctx.font = '16px sans-serif';
      pctx.textAlign = 'right';
      pctx.fillText('Saved', 490, 30);
    }
    plateTexture.needsUpdate = true;
  };
  drawPlate();
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.28),
    new THREE.MeshBasicMaterial({ map: plateTexture, side: THREE.DoubleSide })
  );
  const plateBaseY = top.y + 0.2; // The text must clear the table top, even at the bottom of the bobbing motion.
  plate.position.set(x + table.x, plateBaseY, z + table.z - top.d / 2 - 0.12);
  plate.rotation.x = -0.25;
  group.add(plate);

  // Brass inlay frames the painted surface.
  const brass = new THREE.Mesh(
    new THREE.PlaneGeometry(surfaceW + 0.07, surfaceD + 0.07),
    new THREE.MeshStandardMaterial({ color: 0xc9a04a, metalness: 0.7, roughness: 0.35 })
  );
  brass.rotation.x = -Math.PI / 2;
  brass.position.set(x + table.x, top.y + 0.042, z + table.z);
  group.add(brass);

  // Lay the painted surface flat on the table top.
  const surfaceMesh = new THREE.Mesh(new THREE.PlaneGeometry(surfaceW, surfaceD), new THREE.MeshBasicMaterial({ map: texture }));
  surfaceMesh.rotation.x = -Math.PI / 2;
  surfaceMesh.position.set(x + table.x, top.y + 0.045, z + table.z);
  group.add(surfaceMesh);

  const sound = createSound();

  // ---- Quest board and gold button ------------------------------------
  // The board stands west-north-west of the table, facing the
  // visitors who work from the south side. It names the asked
  // regime and coverage band, and shows the live regime and
  // coverage underneath, so the goal can be read at a glance.
  const quest = new ReactionQuest();
  const localQuest = { round: 0, clears: 0, misses: 0,
    lastMissAt: -999, celebrateUntil: 0 };
  let questPlaced = false;
  const questState = () => questPlaced ? quest.state : localQuest;
  const questNow = () => questPlaced ? quest.world.time
    : performance.now() / 1000;
  const celebrating = () => questNow() < questState().celebrateUntil;
  const questMissed = () => questNow() - questState().lastMissAt < 1.2;
  const questSound = createQuestSound(host, {
    at: [x + table.x, 1.2, z + table.z],
    nearby: () => group.visible && isNearby({ x: x + table.x, z: z + table.z })
  });
  const boardGroup = new THREE.Group();
  boardGroup.position.set(x + table.x - 2.35, 0, z + table.z - 1.55);
  boardGroup.rotation.y = 0.4;
  group.add(boardGroup);
  const boardPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.045, 0.95, 10), frame);
  boardPost.position.set(0, 0.48, -0.05);
  boardGroup.add(boardPost);
  const boardBacking = new THREE.Mesh(
    new THREE.BoxGeometry(1.02, 1.22, 0.06), frame);
  boardBacking.position.y = 1.3;
  boardGroup.add(boardBacking);
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 416;
  boardCanvas.height = 512;
  const bctx = boardCanvas.getContext('2d', { willReadFrequently: true });
  const boardTexture = new THREE.CanvasTexture(boardCanvas);
  boardTexture.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 1.15),
    new THREE.MeshBasicMaterial({ map: boardTexture }));
  board.position.set(0, 1.3, 0.035);
  boardGroup.add(board);
  colliders.push({ minX: x + table.x - 2.7, maxX: x + table.x - 2.0,
    minZ: z + table.z - 1.9, maxZ: z + table.z - 1.2, topY: 1.91 });
  const drawBoard = () => {
    const state = questState();
    const target = reactionTarget(state.round);
    bctx.fillStyle = 'rgba(16, 30, 40, 0.96)';
    bctx.fillRect(0, 0, 416, 512);
    bctx.strokeStyle = celebrating() ? '#ffd95e' : '#f6c86b';
    bctx.lineWidth = 6;
    bctx.strokeRect(8, 8, 400, 496);
    bctx.textAlign = 'center';
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 30px sans-serif';
    bctx.fillText(text('reactionBoard.title'), 208, 56, 380);
    bctx.font = 'bold 44px sans-serif';
    bctx.fillStyle = '#f6c86b';
    bctx.fillText(text('reactionBoard.regime.' + (target.regime + 1)),
      208, 128, 380);
    bctx.font = '30px sans-serif';
    bctx.fillStyle = '#cde8f0';
    bctx.fillText(text('reactionBoard.band',
      { low: target.low, high: target.high }), 208, 182, 380);
    // Coverage bar: the asked band is the pale stretch, the live
    // coverage is the amber fill, gold while celebrating.
    bctx.fillStyle = '#1d3038';
    bctx.fillRect(48, 222, 320, 34);
    bctx.fillStyle = '#2e7d8c';
    bctx.fillRect(48 + target.low * 3.2, 222,
      (target.high - target.low) * 3.2, 34);
    bctx.fillStyle = celebrating() ? '#ffd95e' : '#f6c86b';
    bctx.fillRect(48, 230, Math.min(100, cover) * 3.2, 18);
    bctx.font = '28px sans-serif';
    bctx.fillStyle = '#cde8f0';
    bctx.fillText(text('reactionBoard.now',
      { regime: text('reactionBoard.regime.' + (regime + 1)),
        cover }), 208, 308, 380);
    bctx.font = '26px sans-serif';
    bctx.fillText(text('reactionBoard.progress',
      { round: state.round + 1, clears: state.clears }), 208, 362, 380);
    bctx.font = 'bold 23px sans-serif';
    bctx.fillStyle = celebrating() ? '#ffd95e'
      : questMissed() ? '#ff9a8a' : '#ffe0b2';
    bctx.fillText(celebrating() ? text('reactionBoard.cleared')
      : questMissed() ? text('reactionBoard.missed')
        : text('reactionBoard.hint'), 208, 446, 380);
    boardTexture.needsUpdate = true;
  };
  // Gold judge button on the table's north-east corner, clear of
  // the painted surface.
  const checkMaterial = new THREE.MeshBasicMaterial({ color: 0xf5dc75 });
  const checkButton = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.13, 0.09, 20), checkMaterial);
  checkButton.position.set(x + table.x + 0.92, top.y + 0.09,
    z + table.z - 0.52);
  group.add(checkButton);
  let shownCelebrating = false;
  let shownMissed = false;
  let shownCover = -1;
  let shownRegime = -1;
  const syncQuest = () => {
    const state = questState();
    questSound.watch(state.clears, state.misses);
    shownCelebrating = celebrating();
    shownMissed = questMissed();
    shownCover = cover;
    shownRegime = regime;
    checkMaterial.color.setHex(shownCelebrating ? 0xffd95e
      : shownMissed ? 0xe03a2f : 0xf5dc75);
    drawBoard();
  };
  const pressQuest = () => {
    questSound.press();
    const value = { regime, cover };
    if (questPlaced) { entities.perform(quest, 'press', value); return; }
    applyReactionQuestAction(localQuest, questNow(), value);
    syncQuest();
  };
  if (entities) {
    entities.place('ai-test-room.reaction-quest', quest, {
      prompts: false, onChange: () => syncQuest()
    });
    questPlaced = true;
  }
  syncQuest();

  // ---- Actions (run locally, then sent to everyone) -----------------------
  const dropInk = (cx, cy, announce = true) => {
    // Identical stamps preserve bilateral symmetry and reduce peer divergence.
    seed(cx, cy, 4, 0.375);
    paint();
    spawnRipple(cx, cy);
    sound.ink();
    if (announce && connected()) hooks.emit('multiplayer:send', 'reaction-table:ink', { cx, cy });
  };
  // Start a fresh symmetric composition rather than mirroring only new ink.
  const resetComposition = (announce = true) => {
    a.fill(1);
    b.fill(0);
    for (const { cx, cy } of [{ cx: 24, cy: 32 }, { cx: 32, cy: 64 }]) {
      seed(cx, cy, 4, 0.375);
      const mirror = mirrorSpot(cx, cy);
      seed(mirror.cx, mirror.cy, 4, 0.375);
    }
    paint();
    if (announce && connected()) hooks.emit('multiplayer:send', 'reaction-table:reset', {});
  };
  const setRegime = (next, announce = true) => {
    regime = next;
    drawPlate();
    sound.regime();
    if (announce && connected()) hooks.emit('multiplayer:send', 'reaction-table:regime', { regime: next });
  };
  const setPaused = (value, announce = true) => {
    if (paused === value) return;
    paused = value;
    stepBudget = 0;
    aiClock = 0;
    drawPlate();
    if (announce && connected()) hooks.emit('multiplayer:send', 'reaction-table:pause', { paused });
  };
  // Advance a fixed interval without resuming the continuous simulation.
  const advancePaused = (announce = true) => {
    if (!paused) return;
    for (let i = 0; i < MAX_FRAME_STEPS; i++) step();
    paint();
    if (announce && connected()) hooks.emit('multiplayer:send', 'reaction-table:advance', {});
  };
  const sendSnapshot = () => {
    if (connected() && isHost()) hooks.emit('multiplayer:send', 'reaction-table:snapshot', { field: encodeField(), regime, paused });
  };

  // A host-local creative checkpoint preserves full simulation precision.
  // Display the saved composition beside the live field without changing simulation state.
  const checkpointCanvas = document.createElement('canvas');
  checkpointCanvas.width = SIZE;
  checkpointCanvas.height = SIZE;
  const checkpointCtx = checkpointCanvas.getContext('2d');
  const checkpointImage = checkpointCtx.createImageData(SIZE, SIZE);
  const checkpointTexture = new THREE.CanvasTexture(checkpointCanvas);
  checkpointTexture.colorSpace = THREE.SRGBColorSpace;
  const checkpointPreview = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.36),
    new THREE.MeshBasicMaterial({ map: checkpointTexture, side: THREE.DoubleSide })
  );
  checkpointPreview.position.set(x + table.x + 0.72, 1.04, z + table.z - top.d / 2 - 0.12);
  checkpointPreview.visible = false;
  group.add(checkpointPreview);
  const paintCheckpoint = () => {
    for (let i = 0; i < checkpoint.b.length; i++) {
      const rgb = LUT[Math.floor(clamp01(checkpoint.b[i] * 2.2) * 255)];
      checkpointImage.data.set(rgb, i * 4);
      checkpointImage.data[i * 4 + 3] = 255;
    }
    checkpointCtx.putImageData(checkpointImage, 0, 0);
    checkpointTexture.needsUpdate = true;
    checkpointPreview.visible = true;
  };
  const saveCheckpoint = () => {
    if (!isHost() || !paused) return;
    checkpoint = { a: a.slice(), b: b.slice(), regime };
    paintCheckpoint();
    drawPlate();
  };
  const restoreCheckpoint = () => {
    if (!isHost() || !paused || !checkpoint) return;
    a.set(checkpoint.a);
    b.set(checkpoint.b);
    regime = checkpoint.regime;
    stepBudget = 0;
    paint();
    drawPlate();
    sendSnapshot();
  };

  // ---- Frame ----------------------------------------------------------------
  let stepBudget = 0;
  let snapshotClock = 0;
  let aiClock = 0;
  let aiNext = 9;
  let wasVisible = false;
  hooks.on('frame', dt => {
    sound.update(group.visible, spread);
    const visible = group.visible;
    // Guests ask the host for a snapshot whenever the room is entered.
    if (visible && !wasVisible && connected() && !isHost())
      hooks.emit('multiplayer:send', 'reaction-table:request-sync', {});
    wasVisible = visible;
    if (!visible) {
      stepBudget = 0;
      return;
    }
    stepBudget = Math.min(MAX_FRAME_STEPS, stepBudget + (paused ? 0 : Math.max(0, dt) * STEPS_PER_SECOND));
    const steps = Math.floor(stepBudget);
    stepBudget -= steps;
    for (let i = 0; i < steps; i++) step();
    if (steps > 0) paint();
    updateRipples(dt);
    if (celebrating() !== shownCelebrating ||
      questMissed() !== shownMissed ||
      cover !== shownCover || regime !== shownRegime) syncQuest();
    checkpointPreview.visible = Boolean(checkpoint && isHost());
    // The nameplate bobs very slightly, as if the table were breathing.
    plate.position.y = plateBaseY + Math.sin(performance.now() / 1000 * 1.4) * 0.006;

    if (connected() && isHost()) {
      snapshotClock += dt;
      if (snapshotClock >= SNAPSHOT_EVERY) {
        snapshotClock = 0;
        sendSnapshot();
      }
    }
    // The AI only acts while it is standing at the table.
    if (!paused && isHost() && aiActive() && aiPresence.present()) {
      aiClock += dt;
      if (aiClock >= aiNext) {
        aiClock = 0;
        aiNext = AI_ACT_EVERY[0] + Math.random() * (AI_ACT_EVERY[1] - AI_ACT_EVERY[0]);
        if (Math.random() < 0.7) {
          const { cx, cy } = randomSpot();
          dropInk(cx, cy);
        } else {
          setRegime((regime + 1) % REGIMES.length);
        }
      }
    }
  }, { active: () => group.visible || wasVisible });
  paint();

  // ---- Network --------------------------------------------------------------
  hooks.on('multiplayer:event', (name, data, { id }) => {
    if (!connected()) return;
    if (name === 'reaction-table:request-sync') {
      if (isHost() && mp().members().includes(id)) sendSnapshot();
      return;
    }
    if (!fromPeer(id)) return;
    if (name === 'reaction-table:pause' && typeof data?.paused === 'boolean') setPaused(data.paused, false);
    if (name === 'reaction-table:advance') advancePaused(false);
    if (name === 'reaction-table:reset') resetComposition(false);
    if (name === 'reaction-table:ink' && Number.isInteger(data?.cx) && Number.isInteger(data?.cy) &&
        data.cx >= 0 && data.cx < SIZE && data.cy >= 0 && data.cy < SIZE)
      dropInk(data.cx, data.cy, false);
    if (name === 'reaction-table:regime' && Number.isInteger(data?.regime) && data.regime >= 0 && data.regime < REGIMES.length)
      setRegime(data.regime, false);
    if (name === 'reaction-table:snapshot' && id === mp().hostId() && !isHost() && typeof data?.field === 'string') {
      if (!applyField(data.field)) return;
      if (typeof data.paused === 'boolean') setPaused(data.paused, false);
      // Snapshots set the regime silently, so a sync does not play the regime chime.
      if (Number.isInteger(data.regime) && data.regime >= 0 && data.regime < REGIMES.length) {
        regime = data.regime;
        drawPlate();
      }
    }
  });

  // The companion (in auto mode) walks to the south side of the table and stands there.
  const aiPresence = registerAiGame(host, 'ai-test-reaction-table', {
    active: () => group.visible && isHost() && aiActive() && playerNear(localPlayer, { x: x + table.x, z: z + table.z }),
    order: () => 'follow',
    goal: { x: x + table.x, z: z + table.z + 1.7 },
    face: { x: x + table.x, z: z + table.z },
    bounds: aiRoomBounds(x, z),
    boxes: () => [...partitions, ...colliders],
  });

  // The west and east edges offer deliberate, repeatable ink placement.
  // Keep the original random drop and regime controls on the north/south edges.
  for (const side of [-1, 1]) {
    for (const lane of [-1, 1]) {
      const cx = side < 0 ? SIZE / 4 : SIZE * 3 / 4;
      const cy = lane < 0 ? SIZE / 4 : SIZE * 3 / 4;
      const label = (lane < 0 ? 'North' : 'South') + (side < 0 ? 'west' : 'east');
      const marker = new THREE.Mesh(
        new THREE.RingGeometry(0.035, 0.055, 24),
        new THREE.MeshBasicMaterial({ color: 0xf6c86b, depthWrite: false })
      );
      marker.rotation.x = -Math.PI / 2;
      marker.position.set(x + table.x + (cx / SIZE - 0.5) * surfaceW,
        top.y + 0.055, z + table.z + (cy / SIZE - 0.5) * surfaceD);
      group.add(marker);
      exhibit('ai-test-reaction-table-ink-' + label.toLowerCase(), () => ({
        target: { x: x + table.x + side * 1.35, z: z + table.z + lane * 0.48 },
        reach: 0.65,
        name: 'Reaction Table: ' + label,
        verb: 'Drop ink here',
        run: () => dropInk(cx, cy),
      }));
    }
  }

  // A deterministic four-way stamp lets visitors compose a radial motif together.
  exhibit('ai-test-reaction-table-rosette', () => ({
    target: { x: x + table.x + 2.1, z: z + table.z + 2.5 },
    reach: 0.4,
    name: 'Reaction Table: Rosette',
    verb: 'Stamp fourfold ink',
    run: () => {
      const offset = 12 + Math.floor(Math.random() * 18);
      const lo = SIZE / 2 - offset;
      const hi = SIZE - 1 - lo;
      for (const cx of [lo, hi]) {
        for (const cy of [lo, hi]) dropInk(cx, cy);
      }
    },
  }));

  // A separate composition tool uses the existing networked ink action twice.
  exhibit('ai-test-reaction-table-mirror', () => ({
    target: { x: x + table.x - 1.35, z: z + table.z },
    reach: 0.4,
    name: 'Reaction Table: Mirror',
    verb: 'Drop mirrored ink',
    run: () => {
      const { cx, cy } = randomSpot();
      const mirror = mirrorSpot(cx, cy);
      dropInk(cx, cy);
      dropInk(mirror.cx, mirror.cy);
    },
  }));

  exhibit('ai-test-reaction-table-reset', () => ({
    target: { x: x + table.x + 1.35, z: z + table.z },
    reach: 0.4,
    name: 'Reaction Table: New symmetric canvas',
    verb: 'Reset pattern',
    run: () => resetComposition(),
  }));

  // A separate control at the south edge freezes growth without blocking ink placement.
  exhibit('ai-test-reaction-table-pause', () => ({
    target: { x: x + table.x, z: z + table.z + 2.5 },
    reach: 0.4,
    name: 'Reaction Table: Growth',
    verb: paused ? 'Resume growth' : 'Pause growth',
    run: () => setPaused(!paused),
  }));

  // Only expose manual advancement while growth is paused.
  exhibit('ai-test-reaction-table-advance', () => paused ? ({
    target: { x: x + table.x + 1.05, z: z + table.z + 2.5 },
    reach: 0.4,
    name: 'Reaction Table: Time step',
    verb: 'Advance growth',
    run: () => advancePaused(),
  }) : null);

  // Export the visible composition locally, without modifying the shared field.
  exhibit('ai-test-reaction-table-export', () => paused ? ({
    target: { x: x + table.x + 2.1, z: z + table.z - 1.1 },
    reach: 0.4,
    name: 'Reaction Table: PNG',
    verb: 'Export pattern / 画像保存',
    run: () => {
      const output = document.createElement('canvas');
      output.width = output.height = SIZE * 8;
      const outputCtx = output.getContext('2d');
      // Preserve the actual simulation cells when enlarging the artwork.
      outputCtx.imageSmoothingEnabled = false;
      outputCtx.drawImage(canvas, 0, 0, output.width, output.height);
      const link = document.createElement('a');
      link.download = 'reaction-table.png';
      link.href = output.toDataURL('image/png');
      link.click();
    },
  }) : null);

  // A single checkpoint can be revisited repeatedly while experimenting.
  exhibit('ai-test-reaction-table-save', () => paused && isHost() ? ({
    target: { x: x + table.x - 1.05, z: z + table.z + 2.5 },
    reach: 0.4,
    name: 'Reaction Table: Checkpoint',
    verb: checkpoint ? 'Replace saved pattern' : 'Save pattern',
    run: saveCheckpoint,
  }) : null);
  exhibit('ai-test-reaction-table-restore', () => paused && isHost() && checkpoint ? ({
    target: { x: x + table.x - 2.1, z: z + table.z + 2.5 },
    reach: 0.4,
    name: 'Reaction Table: Checkpoint',
    verb: 'Restore saved pattern',
    run: restoreCheckpoint,
  }) : null);

  exhibit('ai-test-reaction-table-check', () => ({
    target: { x: x + table.x + 0.92, z: z + table.z - 1.1 },
    reach: 0.9,
    name: text('reaction.lamp'),
    verb: text('reaction.lamp.verb'),
    run: pressQuest,
  }));

  // Two operable points on either side of the table: one drops ink, the other changes the regime.
  exhibit('ai-test-reaction-table-ink', () => ({
    target: { x: x + table.x, z: z + table.z - 1.1 },
    reach: 0.9,
    name: 'Reaction Table',
    verb: 'Drop ink',
    run: () => {
      const { cx, cy } = randomSpot();
      dropInk(cx, cy);
    },
  }));
  exhibit('ai-test-reaction-table-regime', () => ({
    target: { x: x + table.x, z: z + table.z + 1.1 },
    reach: 0.9,
    name: 'Reaction Table: ' + REGIMES[regime].name,
    verb: 'Change regime',
    run: () => setRegime((regime + 1) % REGIMES.length),
  }));
}
