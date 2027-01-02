import * as THREE from 'three';
import { EntityObject } from 'metaroom/world/entity/entity-object.js';
import { roomPoint } from './layout.js';
import { createQuestSound } from './quest-sound.js';

// Oracle quest: the board north-west of the three orbs asks for
// a phase pattern (together, a wave, a peak, then finer waves).
// Each orb has its own colour stand on the north side; nudging
// advances that orb's phase by one eighth of a turn, and the
// gold lamp judges the pattern. The offsets are this entity,
// shared by everyone, and the bobbing phase derives from the
// shared world clock plus the offset, so every screen sees the
// same orbs rise and fall together (it used to accumulate phase
// per frame on each screen, nudge only the middle orb, and
// reshuffle with Math.random, so no two visitors saw the same
// oracle and there was nothing to aim for).
export const ORACLE_STEPS = 8;
export const ORACLE_CELEBRATE_SECONDS = 8;
const ORACLE_SPEED = 1.2;

// Asked relative offsets per round, in eighth-turn steps from
// the left orb. Consecutive patterns always differ, so the
// pattern that just cleared can never clear the next round by
// pressing the lamp again; later rounds ask for one-step waves
// that need finer nudging than the quarter-turn patterns.
const ORACLE_PATTERNS = [
  [0, 0, 0], [0, 2, 4], [0, 6, 4], [0, 2, 0],
  [0, 4, 0], [0, 1, 2], [0, 7, 6], [0, 2, 6]
];

export function oracleTarget(round) {
  return ORACLE_PATTERNS[round % ORACLE_PATTERNS.length];
}

// Which orbs already sit at the asked offset from the left
// orb, for the ticks on the board. Judging is relative: the
// whole pattern may stand at any absolute phase, because only
// the rise-and-fall shape is visible.
export function oracleMatched(state) {
  const target = oracleTarget(state.round);
  return state.offsets.map((offset, i) =>
    (offset - state.offsets[0] + ORACLE_STEPS) % ORACLE_STEPS ===
      target[i]);
}

export function oracleMatches(state) {
  return oracleMatched(state).every(Boolean);
}

// One shared oracle operation: 'nudge' advances one orb by a
// step, 'press' judges the pattern at the gold lamp. Returns
// true only on a clear.
export function applyOracleAction(state, action, now, orb) {
  if (action === 'nudge') {
    if (!Number.isInteger(orb) || orb < 0 || orb > 2) return false;
    // Shared diffs need a replaced array, not in-place mutation.
    state.offsets = state.offsets.map((offset, i) =>
      i === orb ? (offset + 1) % ORACLE_STEPS : offset);
    return false;
  }
  if (action !== 'press') return false;
  if (!oracleMatches(state)) {
    state.misses++;
    state.lastMissAt = now;
    return false;
  }
  state.clears++;
  state.round++;
  state.celebrateUntil = now + ORACLE_CELEBRATE_SECONDS;
  return true;
}

export class OracleQuest extends EntityObject {
  // The middle orb starts three steps out, so the first asked
  // pattern (all together) is not already standing there.
  static state = { offsets: [0, 3, 0], round: 0, clears: 0,
    misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  static actions = {
    nudge: { accepts: orb => Number.isInteger(orb), reach: Infinity },
    press: { reach: Infinity }
  };
  nudge(_player, orb) {
    applyOracleAction(this.state, 'nudge', this.world.time, orb);
  }
  press() { applyOracleAction(this.state, 'press', this.world.time); }
}

export function installGrokOracle({
  x, z, group, box, material, exhibit, hooks, text, nameplate,
  colliders, isNearby, frame, entities, host
}) {
  const { x: ox, z: oz } = roomPoint('C', 4.0, 3.5);
  box(ox, 0.35, oz, 1.6, 0.7, 0.8, material(0x0f172a));

  const colors = [0x4fc3f7, 0x66bb6a, 0xffca28];
  const orbs = colors.map((color, i) => {
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 24, 18),
      new THREE.MeshStandardMaterial({
        color, emissive: color, emissiveIntensity: 0.4,
        metalness: 0.3, roughness: 0.2
      })
    );
    orb.position.set(x + ox + (i - 1) * 0.55, 1.35, z + oz);
    group.add(orb);
    return orb;
  });

  const quest = new OracleQuest();
  const local = { offsets: [0, 3, 0], round: 0, clears: 0,
    misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  let placed = false;
  const state = () => placed ? quest.state : local;
  const now = () => placed ? quest.world.time
    : performance.now() / 1000;
  const celebrating = () => now() < state().celebrateUntil;
  const missed = () => now() - state().lastMissAt < 1.2;
  const sound = createQuestSound(host, {
    at: [x + ox, 1.2, z + oz],
    nearby: () => group.visible &&
      isNearby({ x: x + ox, z: z + oz })
  });
  let sync = () => {};
  const perform = (action, orb) => {
    if (action === 'press') sound.press();
    if (placed) { entities.perform(quest, action, orb); return; }
    applyOracleAction(local, action, now(), orb);
    sync();
  };

  // Quest board north-west of the table, facing the visitors
  // who approach from the room centre; the miniature shows the
  // asked rise-and-fall shape with a tick per matched orb.
  const boardGroup = new THREE.Group();
  boardGroup.position.set(x + ox - 1.85, 0, z + oz - 0.75);
  boardGroup.rotation.y = Math.PI + 0.35;
  group.add(boardGroup);
  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.045, 0.95, 10), frame);
  post.position.set(0, 0.48, -0.05);
  boardGroup.add(post);
  const backing = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 1.22, 0.06), frame);
  backing.position.y = 1.3;
  boardGroup.add(backing);
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 384;
  boardCanvas.height = 512;
  const bctx = boardCanvas.getContext('2d',
    { willReadFrequently: true });
  const boardTexture = new THREE.CanvasTexture(boardCanvas);
  boardTexture.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.15),
    new THREE.MeshBasicMaterial({ map: boardTexture }));
  board.position.set(0, 1.3, 0.035);
  boardGroup.add(board);
  colliders.push({ minX: x + ox - 2.15, maxX: x + ox - 1.55,
    minZ: z + oz - 1.05, maxZ: z + oz - 0.45, topY: 1.91 });
  const drawBoard = () => {
    const current = state();
    const target = oracleTarget(current.round);
    const matched = oracleMatched(current);
    bctx.fillStyle = 'rgba(18, 28, 44, 0.96)';
    bctx.fillRect(0, 0, 384, 512);
    bctx.strokeStyle = celebrating() ? '#ffd95e' : '#4fc3f7';
    bctx.lineWidth = 6;
    bctx.strokeRect(8, 8, 368, 496);
    bctx.textAlign = 'center';
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 30px sans-serif';
    bctx.fillText(text('oracleBoard.title'), 192, 56, 350);
    bctx.font = '28px sans-serif';
    bctx.fillStyle = '#cdd8f5';
    bctx.fillText(text('oracleBoard.pattern.' +
      (current.round % ORACLE_PATTERNS.length + 1)), 192, 104, 350);
    // Miniature of the asked shape: each circle stands at the
    // height its orb reaches when the pattern peaks, with a
    // tick under the orbs already in place.
    target.forEach((step, i) => {
      const cx = 96 + i * 96;
      const cy = 210 - Math.sin(step / ORACLE_STEPS *
        Math.PI * 2) * 52;
      bctx.fillStyle = '#' +
        colors[i].toString(16).padStart(6, '0');
      bctx.beginPath();
      bctx.arc(cx, cy, 30, 0, Math.PI * 2);
      bctx.fill();
      bctx.font = 'bold 30px sans-serif';
      bctx.fillStyle = matched[i] ? '#ffd95e' : '#5a6b80';
      bctx.fillText(matched[i] ? '✓' : '・', cx, 306);
    });
    bctx.font = '26px sans-serif';
    bctx.fillStyle = '#cdd8f5';
    bctx.fillText(text('oracleBoard.progress',
      { round: current.round + 1, clears: current.clears }),
      192, 372, 350);
    bctx.font = 'bold 23px sans-serif';
    bctx.fillStyle = celebrating() ? '#ffd95e'
      : missed() ? '#ff9a8a' : '#ffe0b2';
    bctx.fillText(celebrating() ? text('oracleBoard.cleared')
      : missed() ? text('oracleBoard.missed')
        : text('oracleBoard.hint'), 192, 446, 350);
    boardTexture.needsUpdate = true;
  };

  // Stands on the north side, west to east: one colour stand
  // per orb, then the gold lamp that judges.
  const lamp = new THREE.MeshBasicMaterial({ color: 0xf5dc75 });
  const standX = i => ox - 0.9 + i * 0.6;
  for (let i = 0; i < 4; i++) {
    box(standX(i), 0.45, oz - 1.15, 0.36, 0.9, 0.36, frame);
    box(standX(i), 0.97, oz - 1.15, 0.24, 0.14, 0.24,
      i < 3 ? new THREE.MeshBasicMaterial({ color: colors[i] })
        : lamp);
    colliders.push({ minX: x + standX(i) - 0.18,
      maxX: x + standX(i) + 0.18,
      minZ: z + oz - 1.33, maxZ: z + oz - 0.97, topY: 1.04 });
  }

  let shownCelebrating = false;
  let shownMissed = false;
  sync = () => {
    sound.watch(state().clears, state().misses);
    shownCelebrating = celebrating();
    shownMissed = missed();
    lamp.color.setHex(shownCelebrating ? 0xffd95e
      : shownMissed ? 0xe03a2f : 0xf5dc75);
    drawBoard();
  };
  if (entities) {
    entities.place('ai-test-room.oracle-quest', quest, {
      prompts: false, onChange: () => sync()
    });
    placed = true;
  }
  const orbNames = ['left', 'middle', 'right'];
  orbNames.forEach((name, i) => {
    exhibit('ai-test-grok-oracle-' + name, () => ({
      target: { x: x + standX(i), z: z + oz - 1.15 }, reach: 0.75,
      name: text('grokOracle.orb.' + name),
      verb: text('grokOracle.nudge'),
      run: () => perform('nudge', i)
    }));
  });
  exhibit('ai-test-grok-oracle-lamp', () => ({
    target: { x: x + standX(3), z: z + oz - 1.15 }, reach: 0.75,
    name: text('grokOracle.lamp'), verb: text('grokOracle.lamp.verb'),
    run: () => perform('press')
  }));

  hooks.on('frame', () => {
    if (celebrating() !== shownCelebrating ||
      missed() !== shownMissed) sync();
    // Phase derives from the shared clock plus the shared
    // offset, never from per-frame accumulation, so a late
    // joiner and a skipped frame land on the same bobbing.
    const base = now() * ORACLE_SPEED;
    const gold = celebrating();
    orbs.forEach((orb, i) => {
      const phase = base +
        state().offsets[i] / ORACLE_STEPS * Math.PI * 2;
      const lift = Math.sin(phase);
      orb.position.y = 1.35 + lift * 0.12;
      orb.material.color.setHex(gold ? 0xffd95e : colors[i]);
      orb.material.emissive.setHex(gold ? 0xffd95e : colors[i]);
      orb.material.emissiveIntensity =
        0.3 + Math.pow(lift * 0.5 + 0.5, 1.6) * 0.9;
      orb.scale.setScalar(gold ? 1.15 : 1 + lift * 0.08);
    });
  }, { active: () => group.visible &&
    isNearby(orbs[1].position, 14) });
  sync();

  nameplate(ox, 0.85, oz + 0.55, 0, 'Grok 4.7 作');

  colliders.push({
    minX: x + ox - 0.8, maxX: x + ox + 0.8,
    minZ: z + oz - 0.4, maxZ: z + oz + 0.4,
    topY: 0.7
  });
}
