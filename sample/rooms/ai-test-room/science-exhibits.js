import * as THREE from 'three';
import { EntityObject } from 'metaroom/world/entity/entity-object.js';

// Harmonograph quest: the board beside the drawing shows a target
// curve (frequency ratio plus phase). Visitors cycle the ratio while
// it moves, hold the drawing, then step the phase until both match
// the target; that clears the round with a gold line and the next
// target asks for a finer phase. Ratio, phase, hold and progress
// are this entity, shared by everyone. The moving phase is derived
// from the shared anchor instead of local frame accumulation, so a
// late joiner sees the same curve as everyone else, and stepping
// the phase while held reaches every screen (it used to be local).
export const HARMONOGRAPH_RATIOS = [[1, 1], [2, 3], [3, 4], [5, 4]];
export const HARMONOGRAPH_PHASE_STEPS = 16;
export const HARMONOGRAPH_CELEBRATE_SECONDS = 8;
const HARMONOGRAPH_SPEED = 0.35; // radians of phase per second

// Deterministic target for a round. Early rounds only ask for
// quarter phases, later rounds for eighths, then any sixteenth.
// A target never repeats the previous round's combination, so a
// clear cannot instantly clear the next round too.
export function harmonographTarget(round) {
  let seed = (round + 1) * 2246822519 % 4294967296;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const ratio = Math.floor(next() * HARMONOGRAPH_RATIOS.length);
  const grain = round < 2 ? 4 : round < 5 ? 2 : 1;
  let phaseStep = Math.floor(next() * (HARMONOGRAPH_PHASE_STEPS / grain)) * grain;
  if (round > 0) {
    const previous = harmonographTarget(round - 1);
    if (previous.ratio === ratio && previous.phaseStep === phaseStep)
      phaseStep = (phaseStep + 5) % HARMONOGRAPH_PHASE_STEPS;
  }
  return { ratio, phaseStep };
}

export function harmonographPhase(state, now) {
  const base = state.phaseStep * Math.PI * 2 / HARMONOGRAPH_PHASE_STEPS;
  if (state.held) return base;
  return base + Math.max(0, now - state.anchorAt) * HARMONOGRAPH_SPEED;
}

export function harmonographMatches(state) {
  const target = harmonographTarget(state.round);
  return state.held && state.ratio === target.ratio &&
    state.phaseStep === target.phaseStep;
}

// One shared harmonograph operation: 'ratio' cycles the frequency
// ratio (only while moving), 'stepPhase' steps the held phase by one
// sixteenth, 'hold' freezes/resumes. Returns true only on a clear.
export function applyHarmonographAction(state, action, now) {
  if (action === 'ratio') {
    if (state.held) return false;
    state.ratio = (state.ratio + 1) % HARMONOGRAPH_RATIOS.length;
    state.phaseStep = 0;
    state.anchorAt = now;
  } else if (action === 'stepPhase') {
    if (!state.held) return false;
    state.phaseStep = (state.phaseStep + 1) % HARMONOGRAPH_PHASE_STEPS;
  } else if (action === 'hold') {
    if (state.held) {
      state.held = false;
      state.anchorAt = now;
    } else {
      // Snap the moving phase to the nearest sixteenth so the held
      // curve is exactly the shared phaseStep on every screen.
      const step = Math.PI * 2 / HARMONOGRAPH_PHASE_STEPS;
      state.phaseStep = Math.round(harmonographPhase(state, now) / step) %
        HARMONOGRAPH_PHASE_STEPS;
      state.held = true;
    }
  } else return false;
  if (!harmonographMatches(state)) return false;
  state.clears++;
  state.round++;
  state.celebrateUntil = now + HARMONOGRAPH_CELEBRATE_SECONDS;
  return true;
}

export class HarmonographQuest extends EntityObject {
  static state = { ratio: 0, phaseStep: 0, held: false, anchorAt: 0,
    round: 0, clears: 0, celebrateUntil: 0 };
  static actions = {
    ratio: { reach: Infinity },
    stepPhase: { reach: Infinity },
    hold: { reach: Infinity }
  };
  ratio() { applyHarmonographAction(this.state, 'ratio', this.world.time); }
  stepPhase() { applyHarmonographAction(this.state, 'stepPhase', this.world.time); }
  hold() { applyHarmonographAction(this.state, 'hold', this.world.time); }
}

// Pendulum quest: the board beside the pendulums asks for a release
// pattern (together or cascade, alternating each round). Release in
// that pattern, then press the lamp at the moment all three bobs
// line up on the same side; that clears the round with gold bobs
// and the next round accepts a narrower spread. Mode, release
// anchor, round and progress are this entity, shared by everyone:
// angles are derived from the shared anchor instead of local frame
// accumulation, so a late joiner sees the same swing, and releasing
// reaches every screen (it used to restart only on your own).
export const PENDULUM_LENGTHS = [0.8, 1.2, 1.6];
export const PENDULUM_AMPLITUDE = 0.28;
export const PENDULUM_CELEBRATE_SECONDS = 8;

export function pendulumTargetMode(round) {
  return round % 2;
}

// How far apart the three angles may be at the press, in radians.
// Early rounds forgive a wide spread; later rounds ask for a
// tighter line-up, but never below a pressable window.
export function pendulumTolerance(round) {
  return Math.max(0.07, 0.16 - round * 0.015);
}

export function pendulumAngles(state, now) {
  if (state.releasedAt < 0) return [0, 0, 0];
  const elapsed = Math.min(Math.max(0, now - state.releasedAt), 80);
  const amplitude = PENDULUM_AMPLITUDE * Math.exp(-elapsed / 18);
  if (amplitude < 0.005) return [0, 0, 0];
  return PENDULUM_LENGTHS.map((length, i) =>
    amplitude * Math.cos(Math.sqrt(9.81 / length) * elapsed +
      state.releasedMode * i * Math.PI / 2));
}

export function pendulumAligned(state, now) {
  // At the release instant all three bobs sit at full amplitude
  // together, so without a floor the first press would clear the
  // round before any swing happened. The line-up about a second
  // later, on the far side, is the real timing judgement.
  if (state.releasedAt < 0 || now - state.releasedAt < 0.8) return false;
  const angles = pendulumAngles(state, now);
  const mean = angles.reduce((sum, angle) => sum + angle, 0) / angles.length;
  return Math.max(...angles) - Math.min(...angles) <= pendulumTolerance(state.round) &&
    Math.abs(mean) >= 0.1;
}

// One shared pendulum operation: 'mode' switches the release
// pattern and releases in it, 'release' releases in the current
// pattern, 'press' judges the line-up. Returns true only on a clear.
export function applyPendulumAction(state, action, now) {
  if (action === 'mode') {
    state.mode = 1 - state.mode;
    state.releasedMode = state.mode;
    state.releasedAt = now;
  } else if (action === 'release') {
    state.releasedMode = state.mode;
    state.releasedAt = now;
  } else if (action === 'press') {
    if (state.releasedMode !== pendulumTargetMode(state.round) ||
        !pendulumAligned(state, now)) {
      state.misses++;
      state.lastMissAt = now;
      return false;
    }
    state.clears++;
    state.round++;
    state.celebrateUntil = now + PENDULUM_CELEBRATE_SECONDS;
    return true;
  } else return false;
  return false;
}

export class PendulumQuest extends EntityObject {
  static state = { mode: 0, releasedMode: 0, releasedAt: -1,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  static actions = {
    mode: { reach: Infinity },
    release: { reach: Infinity },
    press: { reach: Infinity }
  };
  mode() { applyPendulumAction(this.state, 'mode', this.world.time); }
  release() { applyPendulumAction(this.state, 'release', this.world.time); }
  press() { applyPendulumAction(this.state, 'press', this.world.time); }
}

// Standing-wave quest: the board west of the wave asks for a
// harmonic and a shape (fullest swell or flat line). Cycle the
// harmonic on the wave (or the resonance sculpture), then freeze
// the wave with the observation lamp at the moment it takes that
// shape; that clears the round with a gold wave and the next
// round accepts a narrower moment. Harmonic, frozen phase, round
// and progress are this entity, shared by everyone: the phase is
// derived from the shared anchor instead of local frame
// accumulation, so a frozen shape is the same shape on every
// screen (it used to freeze at a different moment per visitor).
export const WAVE_CELEBRATE_SECONDS = 8;
// A freeze in the first moments after cycling or resuming only
// observes: cycling resets the phase to a full swell, so judging
// at once would clear a peak round before any wave was watched.
export const WAVE_MIN_RUN_SECONDS = 0.5;

// Deterministic target for a round. The harmonic steps by two
// each round, so it always changes, and the shape alternates
// between swell and flat; a clear cannot instantly clear the
// next round too.
export function waveTarget(round) {
  return { harmonic: (round * 2 + 1) % 3, flat: round % 2 === 1 };
}

// How full the swell must be at the freeze, as |amplitude|.
// Early rounds forgive a wide moment; later rounds ask for a
// tighter one. The flat limit keeps the same angular window.
export function wavePeakThreshold(round) {
  return Math.min(0.92, 0.75 + round * 0.03);
}

export function waveTime(state, now) {
  if (state.paused) return state.phaseBase;
  return state.phaseBase + Math.max(0, now - state.anchorAt);
}

export function waveAmplitude(state, now) {
  return Math.cos(2 * (state.harmonic + 1) * waveTime(state, now));
}

export function waveMatches(state, now) {
  const target = waveTarget(state.round);
  if (state.harmonic !== target.harmonic) return false;
  const amplitude = Math.abs(waveAmplitude(state, now));
  const threshold = wavePeakThreshold(state.round);
  return target.flat
    ? amplitude <= Math.sqrt(1 - threshold * threshold)
    : amplitude >= threshold;
}

// One shared standing-wave operation: 'harmonic' cycles the
// harmonic and restarts the wave moving, 'observe' freezes the
// wave (judging the shape) or resumes it. Returns true only on
// a clear.
export function applyWaveAction(state, action, now) {
  if (action === 'harmonic') {
    state.harmonic = (state.harmonic + 1) % 3;
    state.paused = false;
    state.phaseBase = 0;
    state.anchorAt = now;
  } else if (action === 'observe') {
    if (state.paused) {
      state.paused = false;
      state.anchorAt = now;
      return false;
    }
    const watched = now - state.anchorAt >= WAVE_MIN_RUN_SECONDS;
    const cleared = watched && waveMatches(state, now);
    state.phaseBase = waveTime(state, now);
    state.paused = true;
    if (!watched) return false;
    if (!cleared) {
      state.misses++;
      state.lastMissAt = now;
      return false;
    }
    state.clears++;
    state.round++;
    state.celebrateUntil = now + WAVE_CELEBRATE_SECONDS;
    return true;
  } else return false;
  return false;
}

export class WaveQuest extends EntityObject {
  static state = { harmonic: 0, paused: false, phaseBase: 0, anchorAt: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  static actions = {
    harmonic: { reach: Infinity },
    observe: { reach: Infinity }
  };
  harmonic() { applyWaveAction(this.state, 'harmonic', this.world.time); }
  observe() { applyWaveAction(this.state, 'observe', this.world.time); }
}

export function installScienceExhibits({ x, z, group, box, material, exhibit, hooks, text, frame, trim, display, sculpture, colliders, credit, shared, entities, isNearby = () => true }) {
  // A passive diffraction wall: overlapping coloured shadows suggest an optical bench.
  // All pieces are fixed against the north wall, outside the circulation area.
  const spectrum = [0x627cff, 0x60caff, 0x6de4b2, 0xf5dc75, 0xf49b69, 0xe47ab8];
  box(0, 1.65, -41.86, 5.2, 2.1, 0.12, frame);
  const diffraction = new THREE.Group();
  diffraction.position.set(x, 1.65, z - 41.77);
  group.add(diffraction);
  const paneGeometry = new THREE.PlaneGeometry(0.72, 1.65);
  for (let i = 0; i < spectrum.length; i++) {
    const pane = new THREE.Mesh(paneGeometry, new THREE.MeshBasicMaterial({
      color: spectrum[i], transparent: true, opacity: 0.65,
      depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending
    }));
    pane.position.set((i - 2.5) * 0.68, 0, i * 0.008);
    pane.rotation.z = (i - 2.5) * 0.13;
    diffraction.add(pane);
  }
  colliders.push({ minX: x - 2.6, maxX: x + 2.6, minZ: z - 42, maxZ: z - 41.7, topY: 2.7 });
  // Visitors can reshape the optical artwork independently of the resonance mode.
  let opticalMode = 0;
  const opticalTarget = { x, z: z - 40.65 };
  const applyOptics = mode => {
    opticalMode = mode;
    diffraction.children.forEach((pane, i) => {
      const offset = i - 2.5;
      pane.position.x = offset * [0.68, 0.32, 0.48][opticalMode];
      pane.rotation.z = offset * [0.13, -0.22, 0.36][opticalMode];
    });
  };
  exhibit('ai-test-optics', () => ({
    target: opticalTarget, reach: 1.4, name: text('optics', { mode: text('optics.' + (opticalMode + 1)) }), verb: text('optics.verb'),
    run: () => shared ? shared.cycle('science', 'optics') : applyOptics((opticalMode + 1) % 3)
  }));
  // A kinetic pendulum exhibit uses a small-angle model, not a physics engine.
  // Its wall-side footprint leaves the central aisle and exit clear.
  const pendulumX = -4.4, pendulumZ = 2.4;
  box(pendulumX, 0.08, pendulumZ, 2.2, 0.16, 0.85, frame);
  box(pendulumX - 0.98, 1.35, pendulumZ, 0.12, 2.5, 0.12, trim);
  box(pendulumX + 0.98, 1.35, pendulumZ, 0.12, 2.5, 0.12, trim);
  box(pendulumX, 2.6, pendulumZ, 2.1, 0.12, 0.12, trim);
  const pendulums = PENDULUM_LENGTHS.map((length, i) => {
    const pivot = new THREE.Group();
    pivot.position.set(x + pendulumX + (i - 1) * 0.62, 2.54, z + pendulumZ);
    group.add(pivot);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, length, 8), trim);
    rod.position.y = -length / 2;
    pivot.add(rod);
    const bobMaterial = material(spectrum[i * 2]);
    const bob = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), bobMaterial);
    bob.position.y = -length;
    pivot.add(bob);
    return { pivot, length, bobMaterial, bobColor: spectrum[i * 2] };
  });
  colliders.push({ minX: x + pendulumX - 1.1, maxX: x + pendulumX + 1.1,
    minZ: z + pendulumZ - 0.65, maxZ: z + pendulumZ + 0.65, topY: 0.16 });
  // Quest board east of the frame, facing the visitors who stand
  // south of the pendulums; the lamp to press sits on the frame.
  const pendulumQuest = new PendulumQuest();
  const localPendulum = { mode: 0, releasedMode: 0, releasedAt: -1,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  let pendulumPlaced = false;
  const pendulumState = () => pendulumPlaced ? pendulumQuest.state : localPendulum;
  const pendulumNow = () => pendulumPlaced ? pendulumQuest.world.time
    : performance.now() / 1000;
  const pendulumCelebrating = () => pendulumNow() < pendulumState().celebrateUntil;
  const pendulumMissed = () => pendulumNow() - pendulumState().lastMissAt < 1.2;
  const pendulumBoardCanvas = document.createElement('canvas');
  pendulumBoardCanvas.width = 384;
  pendulumBoardCanvas.height = 512;
  const pctx = pendulumBoardCanvas.getContext('2d', { willReadFrequently: true });
  const pendulumBoardTexture = new THREE.CanvasTexture(pendulumBoardCanvas);
  pendulumBoardTexture.colorSpace = THREE.SRGBColorSpace;
  const drawPendulumBoard = () => {
    const state = pendulumState();
    const targetMode = pendulumTargetMode(state.round);
    pctx.fillStyle = 'rgba(32, 49, 59, 0.96)';
    pctx.fillRect(0, 0, 384, 512);
    pctx.strokeStyle = pendulumCelebrating() ? '#ffd95e' : '#75d9e8';
    pctx.lineWidth = 6;
    pctx.strokeRect(8, 8, 368, 496);
    pctx.textAlign = 'center';
    pctx.fillStyle = '#ffffff';
    pctx.font = 'bold 30px sans-serif';
    pctx.fillText(text('pendulumBoard.title'), 192, 52, 350);
    // Three bobs lined up on one side: the moment to press.
    for (let i = 0; i < 3; i++) {
      const bx = 112 + i * 80;
      pctx.strokeStyle = '#cdd8f5';
      pctx.lineWidth = 3;
      pctx.beginPath();
      pctx.moveTo(bx - 34, 96);
      pctx.lineTo(bx, 196);
      pctx.stroke();
      pctx.fillStyle = pendulumCelebrating() ? '#ffd95e'
        : ['#627cff', '#6de4b2', '#f49b69'][i];
      pctx.beginPath();
      pctx.arc(bx, 196, 17, 0, Math.PI * 2);
      pctx.fill();
    }
    pctx.font = '26px sans-serif';
    pctx.fillStyle = '#ffe0b2';
    pctx.fillText(text('pendulumBoard.target',
      { mode: text('pendulumPhase.' + (targetMode + 1)) }), 192, 272, 350);
    pctx.fillStyle = '#cdd8f5';
    pctx.fillText(text('pendulumBoard.current', {
      mode: text('pendulumPhase.' + (state.mode + 1)) +
        (state.mode === targetMode ? ' \u2713' : '') }), 192, 316, 350);
    pctx.fillText(text('pendulumBoard.progress',
      { round: state.round + 1, clears: state.clears }), 192, 360, 350);
    pctx.font = 'bold 24px sans-serif';
    pctx.fillStyle = pendulumCelebrating() ? '#ffd95e'
      : pendulumMissed() ? '#ff9a8a' : '#ffe0b2';
    pctx.fillText(pendulumCelebrating() ? text('pendulumBoard.cleared')
      : pendulumMissed() ? text('pendulumBoard.missed')
        : text('pendulumBoard.hint'), 192, 430, 350);
    pendulumBoardTexture.needsUpdate = true;
  };
  const pendulumBoardX = pendulumX + 1.85;
  box(pendulumBoardX, 1.35, pendulumZ, 1.02, 1.36, 0.08, frame);
  box(pendulumBoardX, 0.34, pendulumZ, 0.1, 0.68, 0.1, trim);
  const pendulumBoard = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.27),
    new THREE.MeshBasicMaterial({ map: pendulumBoardTexture }));
  pendulumBoard.position.set(x + pendulumBoardX, 1.35, z + pendulumZ + 0.05);
  group.add(pendulumBoard);
  colliders.push({ minX: x + pendulumBoardX - 0.51, maxX: x + pendulumBoardX + 0.51,
    minZ: z + pendulumZ - 0.06, maxZ: z + pendulumZ + 0.06, topY: 2.03 });
  const pendulumLamp = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  box(pendulumX + 0.65, 1.15, pendulumZ + 0.42, 0.35, 0.22, 0.08, frame);
  box(pendulumX + 0.65, 1.15, pendulumZ + 0.48, 0.24, 0.13, 0.04, pendulumLamp);
  let shownPendulumCelebrating = false;
  let shownPendulumMissed = false;
  const updatePendulums = () => {
    const angles = pendulumAngles(pendulumState(), pendulumNow());
    pendulums.forEach(({ pivot }, i) => { pivot.rotation.x = angles[i]; });
  };
  const applyPendulum = () => {
    shownPendulumCelebrating = pendulumCelebrating();
    shownPendulumMissed = pendulumMissed();
    pendulumLamp.color.setHex(shownPendulumCelebrating ? 0xffd95e
      : shownPendulumMissed ? 0xe03a2f
        : pendulumState().mode ? 0xf5bd68 : 0x75d9e8);
    for (const { bobMaterial, bobColor } of pendulums)
      bobMaterial.color.setHex(shownPendulumCelebrating ? 0xffd95e : bobColor);
    updatePendulums();
    drawPendulumBoard();
  };
  const performPendulum = action => {
    if (pendulumPlaced) { entities.perform(pendulumQuest, action); return; }
    applyPendulumAction(localPendulum, action, pendulumNow());
    applyPendulum();
  };
  if (entities) {
    entities.place('ai-test-room.pendulum-quest', pendulumQuest, {
      prompts: false, onChange: applyPendulum
    });
    pendulumPlaced = true;
  }
  exhibit('ai-test-pendulum-phase', () => ({
    target: { x: x + pendulumX + 1.35, z: z + pendulumZ + 1.4 }, reach: 0.65,
    name: text('pendulumPhase',
      { mode: text('pendulumPhase.' + (pendulumState().mode + 1)) }),
    verb: text('pendulumPhase.verb'),
    run: () => performPendulum('mode')
  }));
  exhibit('ai-test-pendulums', () => ({
    target: { x: x + pendulumX + 1.35, z: z + pendulumZ },
    reach: 1.2, name: text('pendulums'), verb: text('pendulums.verb'),
    run: () => performPendulum('release')
  }));
  exhibit('ai-test-pendulum-lamp', () => ({
    target: { x: x + pendulumX + 0.65, z: z + pendulumZ + 0.95 },
    reach: 0.8, name: text('pendulumLamp'), verb: text('pendulumLamp.verb'),
    run: () => performPendulum('press')
  }));
  const pendulumPosition = { x: x + pendulumX, z: z + pendulumZ };
  const pendulumSwinging = () => pendulumState().releasedAt >= 0 &&
    pendulumNow() - pendulumState().releasedAt < 72;
  const pendulumActive = () => group.visible && isNearby(pendulumPosition) &&
    (pendulumSwinging() || pendulumCelebrating() !== shownPendulumCelebrating ||
      pendulumMissed() !== shownPendulumMissed);
  hooks.on('frame', () => {
    if (!pendulumActive()) return;
    if (pendulumCelebrating() !== shownPendulumCelebrating ||
        pendulumMissed() !== shownPendulumMissed) { applyPendulum(); return; }
    updatePendulums();
  }, { active: pendulumActive });
  applyPendulum();
  // A wall-mounted standing-wave exhibit compares the first three
  // harmonics, and is a quest: match the board's harmonic and shape.
  const waveX = 4.4, waveZ = 5.78;
  box(waveX, 1.65, waveZ, 2.5, 1.45, 0.12, frame);
  const wavePoints = new Float32Array(65 * 3);
  const waveGeometry = new THREE.BufferGeometry();
  waveGeometry.setAttribute('position', new THREE.BufferAttribute(wavePoints, 3));
  const wave = new THREE.Line(waveGeometry, new THREE.LineBasicMaterial({ color: 0x75d9e8 }));
  wave.position.set(x + waveX, 1.65, z + waveZ - 0.08);
  wave.frustumCulled = false;
  group.add(wave);
  const waveQuest = new WaveQuest();
  const localWave = { harmonic: 0, paused: false, phaseBase: 0,
    anchorAt: performance.now() / 1000, round: 0, clears: 0, misses: 0,
    lastMissAt: -999, celebrateUntil: 0 };
  let wavePlaced = false;
  const waveState = () => wavePlaced ? waveQuest.state : localWave;
  const waveNow = () => wavePlaced ? waveQuest.world.time
    : performance.now() / 1000;
  const waveCelebrating = () => waveNow() < waveState().celebrateUntil;
  const waveMissed = () => waveNow() - waveState().lastMissAt < 1.2;
  // The resonance sculpture shares the harmonic; it registers its
  // colour sync here once its rings exist, further down.
  let resonanceSync = () => {};
  // Fixed nodes remain visible even when the entire string crosses equilibrium.
  const nodeGeometry = new THREE.SphereGeometry(0.035, 12, 8);
  const nodeMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const waveNodes = Array.from({ length: 4 }, () => {
    const marker = new THREE.Mesh(nodeGeometry, nodeMaterial);
    marker.position.z = 0;
    wave.add(marker);
    return marker;
  });
  const updateWave = () => {
    const harmonic = waveState().harmonic + 1;
    const amplitude = waveAmplitude(waveState(), waveNow());
    waveNodes.forEach((marker, i) => {
      marker.visible = i <= harmonic;
      if (marker.visible) marker.position.x = (i / harmonic - 0.5) * 2.2;
    });
    for (let i = 0; i <= 64; i++) {
      const u = i / 64;
      wavePoints[i * 3] = (u - 0.5) * 2.2;
      wavePoints[i * 3 + 1] = 0.48 * Math.sin(Math.PI * harmonic * u) * amplitude;
    }
    waveGeometry.attributes.position.needsUpdate = true;
  };
  // Quest board on the south wall west of the observation lamp,
  // facing the visitors who stand north of the wave.
  const waveBoardCanvas = document.createElement('canvas');
  waveBoardCanvas.width = 384;
  waveBoardCanvas.height = 512;
  const wctx = waveBoardCanvas.getContext('2d', { willReadFrequently: true });
  const waveBoardTexture = new THREE.CanvasTexture(waveBoardCanvas);
  waveBoardTexture.colorSpace = THREE.SRGBColorSpace;
  const drawWaveBoard = () => {
    const state = waveState();
    const target = waveTarget(state.round);
    wctx.fillStyle = 'rgba(32, 49, 59, 0.96)';
    wctx.fillRect(0, 0, 384, 512);
    wctx.strokeStyle = waveCelebrating() ? '#ffd95e' : '#75d9e8';
    wctx.lineWidth = 6;
    wctx.strokeRect(8, 8, 368, 496);
    wctx.textAlign = 'center';
    wctx.fillStyle = '#ffffff';
    wctx.font = 'bold 30px sans-serif';
    wctx.fillText(text('waveBoard.title'), 192, 52, 350);
    // The target shape itself: the asked harmonic at full swell,
    // or the same string flat with its nodes still showing.
    const harmonic = target.harmonic + 1;
    wctx.strokeStyle = waveCelebrating() ? '#ffd95e' : '#75d9e8';
    wctx.lineWidth = 4;
    wctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const u = i / 64;
      const px = 52 + u * 280;
      const py = 170 - (target.flat ? 0
        : 62 * Math.sin(Math.PI * harmonic * u));
      if (i === 0) wctx.moveTo(px, py); else wctx.lineTo(px, py);
    }
    wctx.stroke();
    wctx.fillStyle = '#ffffff';
    for (let i = 0; i <= harmonic; i++) {
      wctx.beginPath();
      wctx.arc(52 + i / harmonic * 280, 170, 6, 0, Math.PI * 2);
      wctx.fill();
    }
    wctx.font = '26px sans-serif';
    wctx.fillStyle = '#ffe0b2';
    wctx.fillText(text('waveBoard.target', {
      harmonic, shape: text('waveShape.' + (target.flat ? 'flat' : 'peak')) }),
      192, 272, 350);
    wctx.fillStyle = '#cdd8f5';
    wctx.fillText(text('waveBoard.current', {
      harmonic: state.harmonic + 1,
      state: text(state.paused ? 'waveBoard.frozen' : 'waveBoard.running') +
        (state.harmonic === target.harmonic ? ' \u2713' : '') }), 192, 316, 350);
    wctx.fillText(text('waveBoard.progress',
      { round: state.round + 1, clears: state.clears }), 192, 360, 350);
    wctx.font = 'bold 24px sans-serif';
    wctx.fillStyle = waveCelebrating() ? '#ffd95e'
      : waveMissed() ? '#ff9a8a' : '#ffe0b2';
    wctx.fillText(waveCelebrating() ? text('waveBoard.cleared')
      : waveMissed() ? text('waveBoard.missed')
        : text('waveBoard.hint'), 192, 430, 350);
    waveBoardTexture.needsUpdate = true;
  };
  const waveBoardX = waveX - 2.85;
  box(waveBoardX, 1.5, waveZ, 1.02, 1.36, 0.08, frame);
  const waveBoard = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.27),
    new THREE.MeshBasicMaterial({ map: waveBoardTexture }));
  waveBoard.position.set(x + waveBoardX, 1.5, z + waveZ - 0.05);
  waveBoard.rotation.y = Math.PI;
  group.add(waveBoard);
  // A visible wall-side control makes the observation action discoverable.
  const observationX = waveX - 1.7;
  const observationLamp = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  box(observationX, 1.25, waveZ, 0.48, 0.38, 0.12, frame);
  box(observationX, 1.25, waveZ - 0.08, 0.32, 0.22, 0.06, observationLamp);
  for (const offset of [-0.055, 0.055]) {
    box(observationX + offset, 1.25, waveZ - 0.12, 0.045, 0.13, 0.025, frame);
  }
  let shownWaveCelebrating = false;
  let shownWaveMissed = false;
  const applyWave = () => {
    shownWaveCelebrating = waveCelebrating();
    shownWaveMissed = waveMissed();
    observationLamp.color.setHex(shownWaveCelebrating ? 0xffd95e
      : shownWaveMissed ? 0xe03a2f
        : waveState().paused ? 0xf5bd68 : 0x75d9e8);
    updateWave();
    drawWaveBoard();
    resonanceSync();
  };
  const performWave = action => {
    if (wavePlaced) { entities.perform(waveQuest, action); return; }
    applyWaveAction(localWave, action, waveNow());
    applyWave();
  };
  if (entities) {
    entities.place('ai-test-room.wave-quest', waveQuest, {
      prompts: false, onChange: applyWave
    });
    wavePlaced = true;
  }
  exhibit('ai-test-standing-wave', () => ({
    target: { x: x + waveX, z: z + 4.6 }, reach: 1.2,
    name: text('wave', { harmonic: waveState().harmonic + 1 }),
    verb: text('wave.verb'),
    run: () => performWave('harmonic')
  }));
  exhibit('ai-test-wave-observation', () => ({
    target: { x: x + observationX, z: z + 4.6 }, reach: 0.9,
    name: text(waveState().paused ? 'waveView.frozen' : 'waveView.running'),
    verb: text(waveState().paused ? 'waveView.resume' : 'waveView.freeze'),
    run: () => performWave('observe')
  }));
  const wavePosition = { x: x + waveX, z: z + waveZ };
  const waveActive = () => group.visible && isNearby(wavePosition) &&
    (!waveState().paused || waveCelebrating() !== shownWaveCelebrating ||
      waveMissed() !== shownWaveMissed);
  hooks.on('frame', () => {
    if (!waveActive()) return;
    if (waveCelebrating() !== shownWaveCelebrating ||
        waveMissed() !== shownWaveMissed) { applyWave(); return; }
    updateWave();
  }, { active: waveActive });
  applyWave();
  // A mechanical drawing exhibit traces two perpendicular oscillations.
  // Mounted on the west wall, it does not occupy the walking surface.
  // The board beside it shows the quest target curve to copy.
  const drawingZ = 0;
  box(-5.84, 1.65, drawingZ, 0.12, 1.8, 2.1, frame);
  const drawingPoints = new Float32Array(257 * 3);
  const drawingGeometry = new THREE.BufferGeometry();
  drawingGeometry.setAttribute('position', new THREE.BufferAttribute(drawingPoints, 3));
  const drawingMaterial = new THREE.LineBasicMaterial({ color: 0xf5dc75 });
  const drawing = new THREE.Line(drawingGeometry, drawingMaterial);
  drawing.position.set(x - 5.75, 1.65, z + drawingZ);
  drawing.frustumCulled = false;
  group.add(drawing);
  const ratios = HARMONOGRAPH_RATIOS;
  const quest = new HarmonographQuest();
  const localQuest = { ratio: 0, phaseStep: 0, held: false, anchorAt: 0,
    round: 0, clears: 0, celebrateUntil: 0 };
  let questPlaced = false;
  const questState = () => questPlaced ? quest.state : localQuest;
  const worldNow = () => questPlaced ? quest.world.time : performance.now() / 1000;
  const celebrating = () => worldNow() < questState().celebrateUntil;
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 384;
  boardCanvas.height = 512;
  const bctx = boardCanvas.getContext('2d', { willReadFrequently: true });
  const boardTexture = new THREE.CanvasTexture(boardCanvas);
  boardTexture.colorSpace = THREE.SRGBColorSpace;
  const drawBoard = () => {
    const state = questState();
    const target = harmonographTarget(state.round);
    const [ta, tb] = ratios[target.ratio];
    const targetPhase = target.phaseStep * Math.PI * 2 / HARMONOGRAPH_PHASE_STEPS;
    bctx.fillStyle = 'rgba(32, 49, 59, 0.96)';
    bctx.fillRect(0, 0, 384, 512);
    bctx.strokeStyle = celebrating() ? '#ffd95e' : '#f5dc75';
    bctx.lineWidth = 6;
    bctx.strokeRect(8, 8, 368, 496);
    bctx.textAlign = 'center';
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 30px sans-serif';
    bctx.fillText(text('harmonographBoard.title'), 192, 48, 350);
    // The target curve itself, drawn the same way as the big line:
    // horizontal follows one oscillation, vertical the other.
    bctx.strokeStyle = celebrating() ? '#ffd95e' : '#f5dc75';
    bctx.lineWidth = 3;
    bctx.beginPath();
    for (let i = 0; i <= 256; i++) {
      const angle = i / 256 * Math.PI * 2;
      const px = 192 + 130 * Math.sin(tb * angle);
      const py = 210 - 105 * Math.sin(ta * angle + targetPhase);
      if (i === 0) bctx.moveTo(px, py); else bctx.lineTo(px, py);
    }
    bctx.stroke();
    const ratioOk = state.ratio === target.ratio;
    const phaseOk = state.held && state.phaseStep === target.phaseStep;
    bctx.font = '26px sans-serif';
    bctx.fillStyle = '#ffe0b2';
    bctx.fillText(text('harmonographBoard.target', {
      ratio: ratios[target.ratio].join(':'), phase: target.phaseStep }), 192, 356, 350);
    bctx.fillStyle = '#cdd8f5';
    bctx.fillText(text('harmonographBoard.current', {
      ratio: ratios[state.ratio].join(':') + (ratioOk ? ' \u2713' : ''),
      phase: state.held ? state.phaseStep + (phaseOk ? ' \u2713' : '') : '-' }), 192, 396, 350);
    bctx.fillText(text('harmonographBoard.progress',
      { round: state.round + 1, clears: state.clears }), 192, 436, 350);
    bctx.font = 'bold 25px sans-serif';
    bctx.fillStyle = celebrating() ? '#ffd95e' : '#ffe0b2';
    bctx.fillText(celebrating() ? text('harmonographBoard.cleared')
      : text('harmonographBoard.hint'), 192, 482, 350);
    boardTexture.needsUpdate = true;
  };
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 1.4),
    new THREE.MeshBasicMaterial({ map: boardTexture }));
  board.position.set(x - 5.76, 1.65, z + drawingZ - 1.72);
  board.rotation.y = Math.PI / 2;
  group.add(board);
  box(-5.84, 1.65, drawingZ - 1.72, 0.12, 1.5, 1.15, frame);
  let shownCelebrating = false;
  const phaseLamp = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  const updateDrawing = () => {
    const state = questState();
    const [a, b] = ratios[state.ratio];
    const phase = harmonographPhase(state, worldNow());
    for (let i = 0; i <= 256; i++) {
      const angle = i / 256 * Math.PI * 2;
      drawingPoints[i * 3 + 1] = 0.72 * Math.sin(a * angle + phase);
      drawingPoints[i * 3 + 2] = 0.9 * Math.sin(b * angle);
    }
    drawingGeometry.attributes.position.needsUpdate = true;
  };
  const applyQuest = () => {
    shownCelebrating = celebrating();
    drawingMaterial.color.setHex(shownCelebrating ? 0xffd95e : 0xf5dc75);
    phaseLamp.color.setHex(questState().held ? 0xf5bd68 : 0x75d9e8);
    updateDrawing();
    drawBoard();
  };
  const performQuest = action => {
    if (questPlaced) { entities.perform(quest, action); return; }
    applyHarmonographAction(localQuest, action, worldNow());
    applyQuest();
  };
  if (entities) {
    entities.place('ai-test-room.harmonograph-quest', quest, {
      prompts: false, onChange: applyQuest
    });
    questPlaced = true;
  }
  exhibit('ai-test-harmonograph', () => ({
    target: { x: x - 4.65, z: z + drawingZ }, reach: 1.1,
    name: text('harmonograph', { ratio: ratios[questState().ratio].join(':') }),
    verb: text(questState().held ? 'harmonograph.phase' : 'harmonograph.ratio'),
    run: () => performQuest(questState().held ? 'stepPhase' : 'ratio')
  }));
  const drawingPosition = { x: x - 5.75, z: z + drawingZ };
  const drawingActive = () => group.visible && isNearby(drawingPosition) &&
    (!questState().held || celebrating() !== shownCelebrating);
  hooks.on('frame', () => {
    if (!drawingActive()) return;
    if (celebrating() !== shownCelebrating) { applyQuest(); return; }
    updateDrawing();
  }, { active: drawingActive });
  // A moire artwork lets visitors rotate one grating against another.
  // Both layers are mounted on the east wall, clear of the workstations.
  box(5.84, 1.65, 1.2, 0.12, 1.8, 2.1, frame);
  const gratingPoints = [];
  const radius = 0.78;
  for (let i = -19; i <= 19; i++) {
    const u = i * 0.04;
    const v = Math.sqrt(radius * radius - u * u);
    gratingPoints.push(0, -v, u, 0, v, u);
  }
  const gratingGeometry = new THREE.BufferGeometry();
  gratingGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gratingPoints, 3));
  const gratingMaterial = new THREE.LineBasicMaterial({ color: 0x9edce8 });
  const fixedGrating = new THREE.LineSegments(gratingGeometry, gratingMaterial);
  fixedGrating.position.set(x + 5.75, 1.65, z + 1.2);
  group.add(fixedGrating);
  const rotatingGrating = new THREE.LineSegments(gratingGeometry, gratingMaterial);
  rotatingGrating.position.copy(fixedGrating.position);
  rotatingGrating.position.x -= 0.012;
  group.add(rotatingGrating);
  const gratingAngles = [0, 3, 6, 12, 24];
  let gratingMode = 0;
  exhibit('ai-test-moire', () => ({
    target: { x: x + 4.65, z: z + 1.2 }, reach: 1.1,
    name: text('moire', { angle: gratingAngles[gratingMode] }), verb: text('moire.verb'),
    run: () => {
      if (shared) { shared.cycle('science', 'moire'); return; }
      gratingMode = (gratingMode + 1) % gratingAngles.length;
      rotatingGrating.rotation.x = gratingAngles[gratingMode] * Math.PI / 180;
    }
  }));
  // A magnetic field atlas visualizes the direction of a pair of ideal dipoles.
  // The panel occupies the north-east wall segment beside the spectrum wall.
  const fieldX = 4.15, fieldZ = -5.78;
  box(fieldX, 1.75, fieldZ, 2.3, 1.5, 0.12, frame);
  const fieldPositions = new Float32Array(15 * 9 * 6);
  const fieldGeometry = new THREE.BufferGeometry();
  fieldGeometry.setAttribute('position', new THREE.BufferAttribute(fieldPositions, 3));
  const fieldLines = new THREE.LineSegments(fieldGeometry,
    new THREE.LineBasicMaterial({ color: 0x9edce8 }));
  fieldLines.position.set(x + fieldX, 1.75, z + fieldZ + 0.08);
  fieldLines.frustumCulled = false;
  group.add(fieldLines);
  let fieldReversed = false;
  const updateField = () => {
    let offset = 0;
    for (let row = -4; row <= 4; row++) {
      for (let col = -7; col <= 7; col++) {
        const u = col * 0.14, v = row * 0.14;
        let bx = 0, by = 0;
        for (const side of [-1, 1]) {
          const dx = u - side * 0.42;
          const r2 = dx * dx + v * v + 0.025;
          const strength = side === 1 && fieldReversed ? -1 : 1;
          const scale = strength / Math.pow(r2, 2.5);
          bx += scale * (3 * dx * dx - r2);
          by += scale * 3 * dx * v;
        }
        const length = Math.hypot(bx, by) || 1;
        const du = 0.052 * bx / length, dv = 0.052 * by / length;
        fieldPositions.set([u - du, v - dv, 0, u + du, v + dv, 0], offset);
        offset += 6;
      }
    }
    fieldGeometry.attributes.position.needsUpdate = true;
  };
  updateField();
  exhibit('ai-test-field-atlas', () => ({
    target: { x: x + fieldX, z: z - 4.65 }, reach: 1.1,
    name: text(fieldReversed ? 'field.opposed' : 'field.aligned'),
    verb: text('field.verb'),
    run: () => shared ? shared.toggle('science', 'fieldReversed') : (fieldReversed = !fieldReversed, updateField())
  }));
  // A perspective relief demonstrates how a projection changes with viewing angle.
  // The shallow north-west panel leaves the floor and workstations unchanged.
  const reliefX = -4.15;
  box(reliefX, 1.75, -5.86, 2.3, 1.5, 0.12, frame);
  const relief = new THREE.Group();
  relief.position.set(x + reliefX, 1.75, z - 5.30);
  group.add(relief);
  const reliefGeometry = new THREE.BufferGeometry();
  const reliefPoints = [];
  for (let i = 0; i < 3; i++) {
    const r = 0.22 + i * 0.19;
    const depth = (i - 1) * 0.16;
    for (let j = 0; j < 6; j++) {
      const a = j * Math.PI / 3, b = (j + 1) * Math.PI / 3;
      reliefPoints.push(r * Math.cos(a), r * Math.sin(a), depth,
        r * Math.cos(b), r * Math.sin(b), depth);
      if (i < 2) {
        reliefPoints.push(r * Math.cos(a), r * Math.sin(a), depth,
          (r + 0.19) * Math.cos(a), (r + 0.19) * Math.sin(a), depth + 0.16);
      }
    }
  }
  reliefGeometry.setAttribute('position', new THREE.Float32BufferAttribute(reliefPoints, 3));
  relief.add(new THREE.LineSegments(reliefGeometry, new THREE.LineBasicMaterial({ color: 0xf5dc75 })));
  const reliefAngles = [0, 25, -25];
  let reliefMode = 0;
  const applyRelief = mode => {
    reliefMode = mode;
    relief.rotation.y = reliefAngles[reliefMode] * Math.PI / 180;
  };
  exhibit('ai-test-perspective-relief', () => ({
    target: { x: x + reliefX, z: z - 4.65 }, reach: 1.1,
    name: text('relief', { angle: reliefAngles[reliefMode] }), verb: text('relief.verb'),
    run: () => shared ? shared.cycle('science', 'relief') : applyRelief((reliefMode + 1) % reliefAngles.length)
  }));
  // A phase portrait turns the existing harmonograph into a visitor-controlled
  // drawing: freeze the motion and advance its phase in deliberate steps.
  const phaseControlZ = drawingZ + 1.45;
  box(-5.84, 1.25, phaseControlZ, 0.12, 0.38, 0.48, frame);
  box(-5.75, 1.25, phaseControlZ, 0.06, 0.22, 0.32, phaseLamp);
  shared?.bind('science', state => {
    applyOptics(state.optics);
    fieldReversed = state.fieldReversed; updateField();
    applyRelief(state.relief);
  });
  exhibit('ai-test-drawing-hold', () => ({
    target: { x: x - 4.65, z: z + phaseControlZ }, reach: 0.65,
    name: text(questState().held ? 'drawing.held' : 'drawing.moving'),
    verb: text(questState().held ? 'drawing.resume' : 'drawing.hold'),
    run: () => performQuest('hold')
  }));
  applyQuest();
  // A discrete-time motion sculpture: equally spaced samples of a rotating
  // wheel can appear to move forwards, stand still, or move backwards.
  // No flashing lights: only the orientation of the sampled wheel changes.
  const aliasX = 17.84, aliasZ = 3.65;
  box(aliasX, 1.65, aliasZ, 0.12, 1.55, 1.55, frame);
  const aliasWheel = new THREE.Group();
  aliasWheel.position.set(x + aliasX - 0.10, 1.65, z + aliasZ);
  group.add(aliasWheel);
  const aliasPoints = [];
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    aliasPoints.push(0, 0.14 * Math.cos(angle), 0.14 * Math.sin(angle),
      0, 0.59 * Math.cos(angle), 0.59 * Math.sin(angle));
  }
  const aliasGeometry = new THREE.BufferGeometry();
  aliasGeometry.setAttribute('position', new THREE.Float32BufferAttribute(aliasPoints, 3));
  aliasWheel.add(new THREE.LineSegments(aliasGeometry,
    new THREE.LineBasicMaterial({ color: 0xf5dc75 })));
  const aliasSteps = [Math.PI / 6, Math.PI / 4, Math.PI / 3];
  // Compare the sampled motion with a continuously rotating reference spoke.
  const aliasReference = new THREE.Group();
  aliasReference.position.copy(aliasWheel.position);
  aliasReference.position.x -= 0.015;
  group.add(aliasReference);
  const referenceGeometry = new THREE.BufferGeometry();
  referenceGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0.63, 0, 0, 0.71, 0
  ], 3));
  aliasReference.add(new THREE.LineSegments(referenceGeometry,
    new THREE.LineBasicMaterial({ color: 0x75d9e8 })));
  let aliasMode = 0, aliasTime = 0, aliasAngle = 0;
  exhibit('ai-test-motion-aliasing', () => ({
    target: { x: x + 16.65, z: z + aliasZ }, reach: 0.85,
    name: text('wheel', { mode: text('wheel.' + (aliasMode + 1)) }), verb: text('wheel.verb'),
    run: () => {
      if (shared) { shared.cycle('science', 'alias'); return; }
      aliasMode = (aliasMode + 1) % aliasSteps.length;
      aliasTime = 0;
      aliasAngle = 0;
      aliasWheel.rotation.x = 0;
      aliasReference.rotation.x = 0;
    }
  }));
  const aliasPosition = { x: x + aliasX, z: z + aliasZ };
  const aliasActive = () => group.visible && isNearby(aliasPosition);
  hooks.on('frame', rawDt => {
    const dt = Math.min(rawDt, 0.05);
    if (!aliasActive()) return;
    aliasReference.rotation.x = (aliasReference.rotation.x + dt * aliasSteps[aliasMode] / 0.18) % (Math.PI * 2);
    aliasTime += dt;
    const steps = Math.floor(aliasTime / 0.18);
    if (!steps) return;
    aliasTime -= steps * 0.18;
    aliasAngle = (aliasAngle + steps * aliasSteps[aliasMode]) % (Math.PI * 2);
    aliasWheel.rotation.x = aliasAngle;
  }, { active: aliasActive });
  // A cellular automaton tapestry grows a pattern from a single seed.
  // The south-west wall is clear of the entrance and central circulation.
  const tapestryX = -4.35, tapestryZ = 5.78;
  box(tapestryX, 1.65, tapestryZ, 2.5, 1.5, 0.12, frame);
  const tapestryRules = [30, 90, 110];
  let tapestryMode = 0;
  const tapestryWidth = 31, tapestryHeight = 15, cell = 0.073;
  const tapestryPoints = new Float32Array(tapestryWidth * tapestryHeight * 6);
  const tapestryGeometry = new THREE.BufferGeometry();
  tapestryGeometry.setAttribute('position', new THREE.BufferAttribute(tapestryPoints, 3));
  const tapestry = new THREE.LineSegments(tapestryGeometry,
    new THREE.LineBasicMaterial({ color: 0x9edce8 }));
  tapestry.position.set(x + tapestryX, 1.65, z + tapestryZ - 0.08);
  tapestry.frustumCulled = false;
  group.add(tapestry);
  const updateTapestry = () => {
    let row = new Uint8Array(tapestryWidth);
    row[Math.floor(tapestryWidth / 2)] = 1;
    let count = 0;
    for (let j = 0; j < tapestryHeight; j++) {
      for (let i = 0; i < tapestryWidth; i++) {
        if (!row[i]) continue;
        const u = (i - (tapestryWidth - 1) / 2) * cell;
        const v = ((tapestryHeight - 1) / 2 - j) * cell;
        tapestryPoints.set([u - cell * 0.38, v, 0, u + cell * 0.38, v, 0], count * 6);
        count++;
      }
      const next = new Uint8Array(tapestryWidth);
      for (let i = 0; i < tapestryWidth; i++) {
        const neighborhood = ((row[i - 1] || 0) << 2) | (row[i] << 1) | (row[i + 1] || 0);
        next[i] = (tapestryRules[tapestryMode] >> neighborhood) & 1;
      }
      row = next;
    }
    tapestryGeometry.setDrawRange(0, count * 2);
    tapestryGeometry.attributes.position.needsUpdate = true;
  };
  updateTapestry();
  exhibit('ai-test-cellular-tapestry', () => ({
    target: { x: x + tapestryX, z: z + 4.65 }, reach: 1.0,
    name: text('tapestry', { rule: tapestryRules[tapestryMode] }),
    verb: text('tapestry.verb'),
    run: () => {
      if (shared) { shared.cycle('science', 'tapestry'); return; }
      tapestryMode = (tapestryMode + 1) % tapestryRules.length;
      updateTapestry();
    }
  }));
  // A visitor can tune the sculpture's orbit without a score or a goal.
  const orbit = new THREE.Group();
  orbit.position.copy(sculpture.position);
  group.add(orbit);
  const ringMaterial = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9 + i * 0.14, 0.018, 8, 48), ringMaterial);
    ring.rotation.set(i * Math.PI / 3, i * Math.PI / 4, 0);
    orbit.add(ring);
  }
  const modes = [0x75d9e8, 0xf5bd68, 0xc4a5ff];
  let mode = 0;
  // The sculpture and standing wave share a resonance setting: the harmonic
  // determines the orbit speed and the sculpture's colour identifies the mode.
  const applyResonance = () => {
    const color = modes[mode];
    ringMaterial.color.setHex(color);
    display.color.setHex(color);
    sculpture.material.color.setHex(color);
    wave.material.color.setHex(waveCelebrating() ? 0xffd95e : color);
  };
  const target = { x, z: z + 1.15 };
  exhibit('ai-test-resonance', () => ({
    target, reach: 1.5,
    name: text('resonance', { harmonic: waveState().harmonic + 1 }),
    verb: text('resonance.verb'),
    run: () => performWave('harmonic')
  }));
  resonanceSync = () => {
    mode = waveState().harmonic;
    applyResonance();
  };
  resonanceSync();
  const orbitPosition = { x: sculpture.position.x, z: sculpture.position.z };
  const orbitActive = () => group.visible && isNearby(orbitPosition);
  hooks.on('frame', rawDt => {
    const dt = Math.min(rawDt, 0.05);
    if (!orbitActive()) return;
    orbit.rotation.y += dt * (0.25 + mode * 0.35);
    orbit.rotation.x += dt * 0.12;
  }, { active: orbitActive });
  // Remaining simple science state, applied only when it actually changes so
  // unrelated shared updates do not restart animations.
  shared?.bind('science', state => {
    if (gratingMode !== state.moire) {
      gratingMode = state.moire;
      rotatingGrating.rotation.x = gratingAngles[gratingMode] * Math.PI / 180;
    }
    if (aliasMode !== state.alias) {
      aliasMode = state.alias;
      aliasTime = 0;
      aliasAngle = 0;
      aliasWheel.rotation.x = 0;
      aliasReference.rotation.x = 0;
    }
    if (tapestryMode !== state.tapestry) {
      tapestryMode = state.tapestry;
      updateTapestry();
    }
  });
  credit(0, 0.82, -41.78);
  credit(pendulumX, 2.76, pendulumZ + 0.07);
  credit(waveX, 0.78, waveZ - 0.09, Math.PI);
  credit(-5.75, 0.62, drawingZ, Math.PI / 2);
  credit(5.75, 0.62, 1.2, -Math.PI / 2);
  credit(fieldX, 0.85, fieldZ + 0.09);
  credit(reliefX, 0.85, -5.77);
  credit(aliasX - 0.1, 0.55, aliasZ, -Math.PI / 2);
  credit(tapestryX, 0.55, tapestryZ - 0.1, Math.PI);
}
