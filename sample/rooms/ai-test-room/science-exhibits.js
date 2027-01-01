import * as THREE from 'three';
import { EntityObject } from 'metaroom/world/entity/entity-object.js';
import { createQuestSound } from './quest-sound.js';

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

// The resonance sculpture is the same harmonic made visible as
// orbiting rings, so it shares this entity instead of keeping a
// second copy of the harmonic that could disagree with the wave.
// Its board asks for a harmonic; press its lamp as the travelling
// orb passes one of the four fixed gates around the sculpture.
// The orbit angles are derived from a shared anchor (preserved
// across harmonic changes, so the rings never jump), instead of
// local frame accumulation that left every visitor looking at a
// different rotation.
export const RESONANCE_ORBIT_SPEEDS = [0.25, 0.6, 0.95];
export const RESONANCE_CELEBRATE_SECONDS = 8;
// Cycling the harmonic must not let a gate the orb happens to be
// passing at that moment clear the round before it was watched.
export const RESONANCE_MIN_RUN_SECONDS = 0.8;

export function resonanceTarget(round) {
  return { harmonic: (round + 1) % 3 };
}

// How close the orb must be to a gate, in radians of orbit yaw.
// Early rounds forgive a wide pass; later rounds ask for a
// tighter one, but never below a pressable window.
export function resonanceTolerance(round) {
  return Math.max(0.14, 0.28 - round * 0.02);
}

export function resonanceAngles(state, now) {
  const elapsed = Math.max(0, now - state.orbitAnchorAt);
  return {
    yaw: state.orbitYawBase + elapsed * RESONANCE_ORBIT_SPEEDS[state.harmonic],
    tilt: state.orbitTiltBase + elapsed * 0.12
  };
}

export function resonanceMatches(state, now) {
  if (state.harmonic !== resonanceTarget(state.resonanceRound).harmonic)
    return false;
  if (now - state.orbitAnchorAt < RESONANCE_MIN_RUN_SECONDS) return false;
  const { yaw } = resonanceAngles(state, now);
  const gate = Math.PI / 2;
  const offset = ((yaw % gate) + gate) % gate;
  return Math.min(offset, gate - offset) <=
    resonanceTolerance(state.resonanceRound);
}

// One shared standing-wave operation: 'harmonic' cycles the
// harmonic and restarts the wave moving, 'observe' freezes the
// wave (judging the shape) or resumes it, 'resonancePress'
// judges the sculpture's orb against its gates. Returns true
// only on a clear.
export function applyWaveAction(state, action, now) {
  if (action === 'harmonic') {
    // Keep the sculpture's rings where they are: fold the orbit
    // so far into the bases before the speed changes under it.
    const { yaw, tilt } = resonanceAngles(state, now);
    state.orbitYawBase = yaw;
    state.orbitTiltBase = tilt;
    state.orbitAnchorAt = now;
    state.harmonic = (state.harmonic + 1) % 3;
    state.paused = false;
    state.phaseBase = 0;
    state.anchorAt = now;
  } else if (action === 'resonancePress') {
    if (!resonanceMatches(state, now)) {
      state.resonanceMisses++;
      state.resonanceLastMissAt = now;
      return false;
    }
    state.resonanceClears++;
    state.resonanceRound++;
    state.resonanceCelebrateUntil = now + RESONANCE_CELEBRATE_SECONDS;
    return true;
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
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0,
    orbitYawBase: 0, orbitTiltBase: 0, orbitAnchorAt: 0,
    resonanceRound: 0, resonanceClears: 0, resonanceMisses: 0,
    resonanceLastMissAt: -999, resonanceCelebrateUntil: 0 };
  static actions = {
    harmonic: { reach: Infinity },
    observe: { reach: Infinity },
    resonancePress: { reach: Infinity }
  };
  harmonic() { applyWaveAction(this.state, 'harmonic', this.world.time); }
  observe() { applyWaveAction(this.state, 'observe', this.world.time); }
  resonancePress() {
    applyWaveAction(this.state, 'resonancePress', this.world.time);
  }
}

// Sampled-wheel quest: the board north of the wheel asks for an
// apparent direction (backward, still or forward) and a spoke
// tilt. Cycle the rotation step on the wheel, watch the sampled
// spokes take that tilt, then press the lamp; that clears the
// round with a gold wheel and the next round accepts a narrower
// tilt. Mode, anchor, round and progress are this entity, shared
// by everyone: both angles are derived from the shared anchor
// instead of local frame accumulation, so the sampled wheel and
// its continuous reference tick agree on every screen (they used
// to drift apart per visitor, and restart only on your own).
export const ALIAS_STEPS = [Math.PI / 6, Math.PI / 4, Math.PI / 3];
export const ALIAS_SAMPLE_SECONDS = 0.18;
export const ALIAS_CELEBRATE_SECONDS = 8;
// Cycling restarts the wheel upright, so a press in the first
// samples would judge a tilt nobody has watched yet; three
// samples must pass before the lamp counts.
export const ALIAS_MIN_WATCH_SECONDS = ALIAS_SAMPLE_SECONDS * 3;

// Deterministic target for a round. The mode steps by two each
// round, so it always changes, and the asked tilt is never the
// upright restart position except in the still mode, where the
// watch floor is what keeps a clear from being instant.
export function aliasTarget(round) {
  const mode = (round * 2 + 2) % 3;
  const tilt = mode === 1 ? 0
    : ((Math.floor(round / 3) + (mode === 2 ? 1 : 2)) % 2 ? 15 : 30) *
      Math.PI / 180;
  return { mode, tilt };
}

// How close the spoke tilt must be, in radians. Early rounds
// forgive the neighbouring sample; later rounds ask for the
// exact sample, but never below a pressable window.
export function aliasTolerance(round) {
  return Math.max(4, 10 - round) * Math.PI / 180;
}

export function aliasAngles(state, now) {
  const elapsed = Math.max(0, now - state.anchorAt);
  const step = ALIAS_STEPS[state.mode];
  const sampled = Math.floor(elapsed / ALIAS_SAMPLE_SECONDS) * step;
  const spoke = Math.PI / 4;
  return {
    sampled,
    reference: elapsed * step / ALIAS_SAMPLE_SECONDS,
    tilt: ((sampled % spoke) + spoke) % spoke
  };
}

export function aliasMatches(state, now) {
  const target = aliasTarget(state.round);
  if (state.mode !== target.mode) return false;
  if (now - state.anchorAt < ALIAS_MIN_WATCH_SECONDS) return false;
  const spoke = Math.PI / 4;
  const offset = Math.abs(aliasAngles(state, now).tilt - target.tilt);
  return Math.min(offset, spoke - offset) <= aliasTolerance(state.round);
}

// One shared sampled-wheel operation: 'mode' cycles the rotation
// step and restarts the wheel upright, 'press' judges the tilt.
// Returns true only on a clear.
export function applyAliasAction(state, action, now) {
  if (action === 'mode') {
    state.mode = (state.mode + 1) % ALIAS_STEPS.length;
    state.anchorAt = now;
  } else if (action === 'press') {
    if (!aliasMatches(state, now)) {
      state.misses++;
      state.lastMissAt = now;
      return false;
    }
    state.clears++;
    state.round++;
    state.celebrateUntil = now + ALIAS_CELEBRATE_SECONDS;
    return true;
  } else return false;
  return false;
}

export class AliasQuest extends EntityObject {
  static state = { mode: 0, anchorAt: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  static actions = {
    mode: { reach: Infinity },
    press: { reach: Infinity }
  };
  mode() { applyAliasAction(this.state, 'mode', this.world.time); }
  press() { applyAliasAction(this.state, 'press', this.world.time); }
}

// Cellular tapestry quest: the board east of the tapestry shows a
// target pattern. Cycle the growth rule on the tapestry, shift the
// seed with the green lamp, then press the gold lamp as the growing
// pattern reaches the asked generation; that clears the round with
// a gold tapestry and later rounds ask for a seed further from the
// centre, a deeper generation and an exact press. Rule, seed,
// growth anchor, round and progress are this entity, shared by
// everyone: the grown generation is derived from the shared anchor
// instead of local frame accumulation, so a late joiner sees the
// same rows, and changing the rule or seed regrows it everywhere
// (the seed used to sit fixed in the centre, on your screen only).
export const TAPESTRY_RULES = [30, 90, 110];
export const TAPESTRY_WIDTH = 31;
export const TAPESTRY_HEIGHT = 15;
export const TAPESTRY_SEED_LIMIT = 6;
export const TAPESTRY_ROW_SECONDS = 0.55;
export const TAPESTRY_CELEBRATE_SECONDS = 8;
// Rows of pause at full growth before the pattern regrows.
const TAPESTRY_PAUSE_ROWS = 3;

// Deterministic target for a round. The asked seed starts near the
// centre and moves outward, the asked generation deepens, and a
// target never repeats the previous round's combination, so a
// clear cannot instantly clear the next round too.
export function tapestryTarget(round) {
  // A splitmix-style hash of the round, so neighbouring rounds
  // ask for unrelated patterns instead of drifting slowly.
  let seed = (round + 1) * 0x9e3779b1 >>> 0;
  const next = () => {
    seed = seed + 0x9e3779b9 >>> 0;
    let z = seed;
    z = Math.imul(z ^ z >>> 16, 0x21f0aaad);
    z = Math.imul(z ^ z >>> 15, 0x735a2d97);
    return ((z ^ z >>> 15) >>> 0) / 4294967296;
  };
  const rule = Math.floor(next() * TAPESTRY_RULES.length);
  const reach = Math.min(TAPESTRY_SEED_LIMIT, 2 + Math.floor(round / 2));
  let seedOffset = Math.floor(next() * (reach * 2 + 1)) - reach;
  const depth = round < 2 ? 4 : 7;
  let row = 6 + Math.floor(next() * depth);
  if (round === 0 && rule === 0 && seedOffset === 0) seedOffset = 1;
  if (round > 0) {
    const previous = tapestryTarget(round - 1);
    if (previous.rule === rule && previous.seed === seedOffset &&
        previous.row === row)
      row = 6 + (row - 6 + 1) % 7;
  }
  return { rule, seed: seedOffset, row };
}

// How far from the asked generation a press may land, in rows.
// Early rounds forgive the neighbouring row; later rounds ask for
// the exact row, which still lasts a whole row interval.
export function tapestryTolerance(round) {
  return round < 3 ? 1 : 0;
}

// Generations grown so far in this cycle, 1..15. The full pattern
// rests for a few rows, then regrows from the seed.
export function tapestryGeneration(state, now) {
  const cycle = (TAPESTRY_HEIGHT + TAPESTRY_PAUSE_ROWS) *
    TAPESTRY_ROW_SECONDS;
  const elapsed = Math.max(0, now - state.anchorAt) % cycle;
  return Math.min(TAPESTRY_HEIGHT,
    Math.floor(elapsed / TAPESTRY_ROW_SECONDS) + 1);
}

export function tapestryMatches(state, now) {
  const target = tapestryTarget(state.round);
  return state.rule === target.rule && state.seed === target.seed &&
    Math.abs(tapestryGeneration(state, now) - target.row) <=
      tapestryTolerance(state.round);
}

// One shared tapestry operation: 'rule' cycles the growth rule,
// 'seed' shifts the seed one cell right (wrapping at the edge),
// 'press' judges the grown generation. Changing the rule or seed
// restarts the growth, so a press right after a change judges a
// pattern nobody has watched grow yet and cannot clear.
// Returns true only on a clear.
export function applyTapestryAction(state, action, now) {
  if (action === 'rule') {
    state.rule = (state.rule + 1) % TAPESTRY_RULES.length;
    state.anchorAt = now;
  } else if (action === 'seed') {
    state.seed = state.seed >= TAPESTRY_SEED_LIMIT
      ? -TAPESTRY_SEED_LIMIT : state.seed + 1;
    state.anchorAt = now;
  } else if (action === 'press') {
    if (!tapestryMatches(state, now)) {
      state.misses++;
      state.lastMissAt = now;
      return false;
    }
    state.clears++;
    state.round++;
    state.celebrateUntil = now + TAPESTRY_CELEBRATE_SECONDS;
    return true;
  } else return false;
  return false;
}

export class TapestryQuest extends EntityObject {
  static state = { rule: 0, seed: 0, anchorAt: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  static actions = {
    rule: { reach: Infinity },
    seed: { reach: Infinity },
    press: { reach: Infinity }
  };
  rule() { applyTapestryAction(this.state, 'rule', this.world.time); }
  seed() { applyTapestryAction(this.state, 'seed', this.world.time); }
  press() { applyTapestryAction(this.state, 'press', this.world.time); }
}

// Triptych quest: three wall pieces in the entrance room (the
// moire gratings on the east wall, the magnetic field atlas and
// the perspective relief flanking the north doorway) form one
// quest. The board beside the gratings asks for a combination;
// each piece turns gold as it matches, and pressing the lamp
// under the board with every asked piece matching clears the
// round. The first round asks for two pieces, later rounds for
// all three. The three settings, round and progress are this
// entity, shared by everyone (they used to be three separate
// simple shared switches with no goal between them).
export const TRIPTYCH_MOIRE_ANGLES = [0, 3, 6, 12, 24];
export const TRIPTYCH_RELIEF_ANGLES = [0, 25, -25];
export const TRIPTYCH_CELEBRATE_SECONDS = 8;

// Deterministic target for a round. A null relief is not asked
// (first round only). The moire or field ask always differs from
// the previous round, so the combination that just cleared can
// never clear the next round by pressing the lamp again, and
// the first target differs from the untouched wall.
export function triptychTarget(round) {
  let seed = (round + 1) * 0x85ebca6b >>> 0;
  const next = () => {
    seed = seed + 0x9e3779b9 >>> 0;
    let z = seed;
    z = Math.imul(z ^ z >>> 16, 0x21f0aaad);
    z = Math.imul(z ^ z >>> 15, 0x735a2d97);
    return ((z ^ z >>> 15) >>> 0) / 4294967296;
  };
  let moire = Math.floor(next() * TRIPTYCH_MOIRE_ANGLES.length);
  const field = next() < 0.5;
  const relief = round < 1 ? null
    : Math.floor(next() * TRIPTYCH_RELIEF_ANGLES.length);
  if (round === 0 && moire === 0 && !field) moire = 1;
  if (round > 0) {
    const previous = triptychTarget(round - 1);
    if (previous.moire === moire && previous.field === field)
      moire = (moire + 1) % TRIPTYCH_MOIRE_ANGLES.length;
  }
  return { moire, field, relief };
}

// Which pieces already match the round's target, for the gold
// feedback on each wall and the ticks on the board. A piece
// that is not asked counts as matching.
export function triptychMatched(state) {
  const target = triptychTarget(state.round);
  return {
    moire: state.moire === target.moire,
    field: state.field === target.field,
    relief: target.relief === null || state.relief === target.relief
  };
}

export function triptychMatches(state) {
  const matched = triptychMatched(state);
  return matched.moire && matched.field && matched.relief;
}

// One shared triptych operation: 'moire' rotates the grating,
// 'field' reverses one dipole, 'relief' turns the relief, and
// 'press' judges the combination at the board's lamp.
// Returns true only on a clear.
export function applyTriptychAction(state, action, now) {
  if (action === 'moire')
    state.moire = (state.moire + 1) % TRIPTYCH_MOIRE_ANGLES.length;
  else if (action === 'field') state.field = !state.field;
  else if (action === 'relief')
    state.relief = (state.relief + 1) % TRIPTYCH_RELIEF_ANGLES.length;
  else if (action === 'press') {
    if (!triptychMatches(state)) {
      state.misses++;
      state.lastMissAt = now;
      return false;
    }
    state.clears++;
    state.round++;
    state.celebrateUntil = now + TRIPTYCH_CELEBRATE_SECONDS;
    return true;
  } else return false;
  return false;
}

export class TriptychQuest extends EntityObject {
  static state = { moire: 0, field: false, relief: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  static actions = {
    moire: { reach: Infinity },
    field: { reach: Infinity },
    relief: { reach: Infinity },
    press: { reach: Infinity }
  };
  moire() { applyTriptychAction(this.state, 'moire', this.world.time); }
  field() { applyTriptychAction(this.state, 'field', this.world.time); }
  relief() { applyTriptychAction(this.state, 'relief', this.world.time); }
  press() { applyTriptychAction(this.state, 'press', this.world.time); }
}

// Spectrum wall quest: the board east of the wall asks for a
// pattern of the six coloured panes. Three stands in front of
// the wall cycle the pane spacing, the fan tilt and the colour
// order; the gold lamp judges. Round 1 asks only for the
// spacing, round 2 adds the tilt, later rounds ask for all
// three, and a clear turns the panes gold. Spacing, tilt, order
// and progress are this entity, shared by everyone (the wall
// used to be one plain shared cycle of three preset modes, so
// spacing and tilt could never be set independently).
export const OPTICS_SPACINGS = [0.68, 0.32, 0.48];
export const OPTICS_TILTS = [0.13, -0.22, 0.36];
export const OPTICS_CELEBRATE_SECONDS = 8;

// Deterministic target for a round. A null tilt or order is not
// asked yet. The asked spacing always differs from the previous
// round, so the pattern that just cleared can never clear the
// next round by pressing the lamp again, and the first target
// differs from the untouched wall.
export function opticsTarget(round) {
  let seed = (round + 1) * 0x9e3779b1 >>> 0;
  const next = () => {
    seed = seed + 0x85ebca6b >>> 0;
    let z = seed;
    z = Math.imul(z ^ z >>> 13, 0xc2b2ae35);
    return ((z ^ z >>> 16) >>> 0) / 4294967296;
  };
  let spacing = Math.floor(next() * OPTICS_SPACINGS.length);
  const tilt = round < 1 ? null
    : Math.floor(next() * OPTICS_TILTS.length);
  const order = round < 2 ? null : next() < 0.5;
  if (round === 0 && spacing === 0) spacing = 1;
  if (round > 0 && opticsTarget(round - 1).spacing === spacing)
    spacing = (spacing + 1) % OPTICS_SPACINGS.length;
  return { spacing, tilt, order };
}

// Which settings already match the round's target, for the ticks
// on the board. A setting that is not asked counts as matching.
export function opticsMatched(state) {
  const target = opticsTarget(state.round);
  return {
    spacing: state.spacing === target.spacing,
    tilt: target.tilt === null || state.tilt === target.tilt,
    order: target.order === null || state.order === target.order
  };
}

export function opticsMatches(state) {
  const matched = opticsMatched(state);
  return matched.spacing && matched.tilt && matched.order;
}

// One shared spectrum operation: 'spacing' and 'tilt' cycle the
// panes, 'order' reverses the colour order, and 'press' judges
// the pattern at the gold lamp. Returns true only on a clear.
export function applyOpticsAction(state, action, now) {
  if (action === 'spacing')
    state.spacing = (state.spacing + 1) % OPTICS_SPACINGS.length;
  else if (action === 'tilt')
    state.tilt = (state.tilt + 1) % OPTICS_TILTS.length;
  else if (action === 'order') state.order = !state.order;
  else if (action === 'press') {
    if (!opticsMatches(state)) {
      state.misses++;
      state.lastMissAt = now;
      return false;
    }
    state.clears++;
    state.round++;
    state.celebrateUntil = now + OPTICS_CELEBRATE_SECONDS;
    return true;
  } else return false;
  return false;
}

export class OpticsQuest extends EntityObject {
  static state = { spacing: 0, tilt: 0, order: false,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  static actions = {
    spacing: { reach: Infinity },
    tilt: { reach: Infinity },
    order: { reach: Infinity },
    press: { reach: Infinity }
  };
  spacing() { applyOpticsAction(this.state, 'spacing', this.world.time); }
  tilt() { applyOpticsAction(this.state, 'tilt', this.world.time); }
  order() { applyOpticsAction(this.state, 'order', this.world.time); }
  press() { applyOpticsAction(this.state, 'press', this.world.time); }
}

export function installScienceExhibits({ x, z, group, box, material, exhibit, hooks, text, frame, trim, display, sculpture, colliders, credit, entities, host, isNearby = () => true }) {
  const soundAt = (dx, dz) => createQuestSound(host, {
    at: [x + dx, 1.2, z + dz],
    nearby: () => group.visible && isNearby({ x: x + dx, z: z + dz })
  });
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
  // Spectrum quest stands in front of the wall, west to east:
  // spacing, tilt, colour order, and the gold lamp that judges.
  // The board east of the wall shows the asked pattern as a
  // miniature of the panes plus a tick per matched setting.
  const opticsQuest = new OpticsQuest();
  const localOptics = { spacing: 0, tilt: 0, order: false,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  let opticsPlaced = false;
  const opticsState = () => opticsPlaced ? opticsQuest.state : localOptics;
  const opticsNow = () => opticsPlaced ? opticsQuest.world.time
    : performance.now() / 1000;
  const opticsCelebrating = () =>
    opticsNow() < opticsState().celebrateUntil;
  const opticsMissed = () =>
    opticsNow() - opticsState().lastMissAt < 1.2;
  const opticsSound = soundAt(0, -40.9);
  let syncOptics = () => {};
  const performOptics = action => {
    if (action === 'press') opticsSound.press();
    if (opticsPlaced) { entities.perform(opticsQuest, action); return; }
    applyOpticsAction(localOptics, action, opticsNow());
    syncOptics();
  };
  const opticsBoardCanvas = document.createElement('canvas');
  opticsBoardCanvas.width = 384;
  opticsBoardCanvas.height = 512;
  const opticsCtx = opticsBoardCanvas.getContext('2d',
    { willReadFrequently: true });
  const opticsBoardTexture = new THREE.CanvasTexture(opticsBoardCanvas);
  opticsBoardTexture.colorSpace = THREE.SRGBColorSpace;
  const drawOpticsBoard = () => {
    const state = opticsState();
    const target = opticsTarget(state.round);
    const matched = opticsMatched(state);
    const mark = ok => ok ? ' \u2713' : '';
    opticsCtx.fillStyle = 'rgba(32, 49, 59, 0.96)';
    opticsCtx.fillRect(0, 0, 384, 512);
    opticsCtx.strokeStyle = opticsCelebrating() ? '#ffd95e' : '#9edce8';
    opticsCtx.lineWidth = 6;
    opticsCtx.strokeRect(8, 8, 368, 496);
    opticsCtx.textAlign = 'center';
    opticsCtx.fillStyle = '#ffffff';
    opticsCtx.font = 'bold 30px sans-serif';
    opticsCtx.fillText(text('opticsBoard.title'), 192, 56, 350);
    // Miniature of the asked pattern; settings not asked yet
    // show the wall as it stands, so the miniature is always
    // a pattern the visitor can actually reach this round.
    const spacing = OPTICS_SPACINGS[target.spacing];
    const tilt = OPTICS_TILTS[target.tilt ?? state.tilt];
    const reversed = target.order ?? state.order;
    opticsCtx.save();
    opticsCtx.translate(192, 150);
    opticsCtx.globalAlpha = 0.75;
    for (let i = 0; i < spectrum.length; i++) {
      const offset = i - 2.5;
      opticsCtx.save();
      opticsCtx.translate(offset * spacing * 82, 0);
      opticsCtx.rotate(-offset * tilt);
      opticsCtx.fillStyle = '#' + spectrum[reversed
        ? spectrum.length - 1 - i : i].toString(16).padStart(6, '0');
      opticsCtx.fillRect(-19, -44, 38, 88);
      opticsCtx.restore();
    }
    opticsCtx.restore();
    opticsCtx.globalAlpha = 1;
    opticsCtx.font = '28px sans-serif';
    const rows = [
      [text('opticsBoard.spacing', {
        mode: text('opticsSpacing.' + (target.spacing + 1)),
        mark: mark(matched.spacing) }), matched.spacing],
      [target.tilt === null
        ? text('opticsBoard.tiltFree')
        : text('opticsBoard.tilt', {
          mode: text('opticsTilt.' + (target.tilt + 1)),
          mark: mark(matched.tilt) }), matched.tilt],
      [target.order === null
        ? text('opticsBoard.orderFree')
        : text('opticsBoard.order', {
          mode: text(target.order
            ? 'opticsOrder.reversed' : 'opticsOrder.normal'),
          mark: mark(matched.order) }), matched.order]
    ];
    rows.forEach(([label, ok], i) => {
      opticsCtx.fillStyle = ok ? '#ffd95e' : '#cdd8f5';
      opticsCtx.fillText(label, 192, 252 + i * 52, 350);
    });
    opticsCtx.font = '26px sans-serif';
    opticsCtx.fillStyle = '#cdd8f5';
    opticsCtx.fillText(text('opticsBoard.progress',
      { round: state.round + 1, clears: state.clears }), 192, 428, 350);
    opticsCtx.font = 'bold 23px sans-serif';
    opticsCtx.fillStyle = opticsCelebrating() ? '#ffd95e'
      : opticsMissed() ? '#ff9a8a' : '#ffe0b2';
    opticsCtx.fillText(opticsCelebrating() ? text('opticsBoard.cleared')
      : opticsMissed() ? text('opticsBoard.missed')
        : text('opticsBoard.hint'), 192, 478, 350);
    opticsBoardTexture.needsUpdate = true;
  };
  box(3.55, 1.65, -41.86, 1.14, 1.5, 0.12, frame);
  const opticsBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 1.36),
    new THREE.MeshBasicMaterial({ map: opticsBoardTexture }));
  opticsBoard.position.set(x + 3.55, 1.65, z - 41.78);
  group.add(opticsBoard);
  const opticsLamp = new THREE.MeshBasicMaterial({ color: 0xf5dc75 });
  const opticsStands = [
    ['spacing', -1.8, 0x60caff], ['tilt', -0.6, 0xb49be8],
    ['order', 0.6, 0xe47ab8], ['press', 1.8, null]
  ];
  for (const [, dx, color] of opticsStands) {
    box(dx, 0.45, -40.95, 0.36, 0.9, 0.36, frame);
    box(dx, 0.97, -40.95, 0.24, 0.14, 0.24,
      color === null ? opticsLamp
        : new THREE.MeshBasicMaterial({ color }));
    colliders.push({ minX: x + dx - 0.18, maxX: x + dx + 0.18,
      minZ: z - 41.13, maxZ: z - 40.77, topY: 1.04 });
  }
  let shownOpticsCelebrating = false;
  let shownOpticsMissed = false;
  syncOptics = () => {
    opticsSound.watch(opticsState().clears, opticsState().misses);
    shownOpticsCelebrating = opticsCelebrating();
    shownOpticsMissed = opticsMissed();
    const state = opticsState();
    diffraction.children.forEach((pane, i) => {
      const offset = i - 2.5;
      pane.position.x = offset * OPTICS_SPACINGS[state.spacing];
      pane.rotation.z = offset * OPTICS_TILTS[state.tilt];
      pane.material.color.setHex(shownOpticsCelebrating ? 0xffd95e
        : spectrum[state.order ? spectrum.length - 1 - i : i]);
    });
    opticsLamp.color.setHex(shownOpticsCelebrating ? 0xffd95e
      : shownOpticsMissed ? 0xe03a2f : 0xf5dc75);
    drawOpticsBoard();
  };
  if (entities) {
    entities.place('ai-test-room.optics-quest', opticsQuest, {
      prompts: false, onChange: () => syncOptics()
    });
    opticsPlaced = true;
  }
  exhibit('ai-test-optics-spacing', () => ({
    target: { x: x - 1.8, z: z - 40.95 }, reach: 0.75,
    name: text('opticsSpacing',
      { mode: text('opticsSpacing.' + (opticsState().spacing + 1)) }),
    verb: text('opticsSpacing.verb'),
    run: () => performOptics('spacing')
  }));
  exhibit('ai-test-optics-tilt', () => ({
    target: { x: x - 0.6, z: z - 40.95 }, reach: 0.75,
    name: text('opticsTilt',
      { mode: text('opticsTilt.' + (opticsState().tilt + 1)) }),
    verb: text('opticsTilt.verb'),
    run: () => performOptics('tilt')
  }));
  exhibit('ai-test-optics-order', () => ({
    target: { x: x + 0.6, z: z - 40.95 }, reach: 0.75,
    name: text('opticsOrder', { mode: text(opticsState().order
      ? 'opticsOrder.reversed' : 'opticsOrder.normal') }),
    verb: text('opticsOrder.verb'),
    run: () => performOptics('order')
  }));
  exhibit('ai-test-optics-lamp', () => ({
    target: { x: x + 1.8, z: z - 40.95 }, reach: 0.75,
    name: text('opticsLamp'), verb: text('opticsLamp.verb'),
    run: () => performOptics('press')
  }));
  const opticsPosition = { x, z: z - 41 };
  const opticsActive = () => group.visible && isNearby(opticsPosition);
  hooks.on('frame', () => {
    if (!opticsActive()) return;
    if (opticsCelebrating() !== shownOpticsCelebrating ||
        opticsMissed() !== shownOpticsMissed) syncOptics();
  }, { active: opticsActive });
  syncOptics();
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
  const pendulumSound = soundAt(pendulumX, pendulumZ);
  const applyPendulum = () => {
    pendulumSound.watch(pendulumState().clears, pendulumState().misses);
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
    if (action === 'press') pendulumSound.press();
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
    lastMissAt: -999, celebrateUntil: 0,
    orbitYawBase: 0, orbitTiltBase: 0,
    orbitAnchorAt: performance.now() / 1000,
    resonanceRound: 0, resonanceClears: 0, resonanceMisses: 0,
    resonanceLastMissAt: -999, resonanceCelebrateUntil: 0 };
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
  const waveSound = soundAt(waveX, waveZ);
  const resonanceSound = soundAt(0, 1.15);
  const applyWave = () => {
    waveSound.watch(waveState().clears, waveState().misses);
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
    if (action === 'observe') waveSound.press();
    if (action === 'resonancePress') resonanceSound.press();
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
  const harmonographSound = soundAt(-5.75, drawingZ);
  const applyQuest = () => {
    harmonographSound.watch(questState().clears);
    shownCelebrating = celebrating();
    drawingMaterial.color.setHex(shownCelebrating ? 0xffd95e : 0xf5dc75);
    phaseLamp.color.setHex(questState().held ? 0xf5bd68 : 0x75d9e8);
    updateDrawing();
    drawBoard();
  };
  const performQuest = action => {
    if (action === 'hold') harmonographSound.press();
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
  // The triptych quest joins the next three wall pieces: the
  // moire gratings here on the east wall, then the field atlas
  // and the relief flanking the north doorway. Its board and
  // lamp hang south of the gratings, added after the relief.
  const triptychQuest = new TriptychQuest();
  const localTriptych = { moire: 0, field: false, relief: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  let triptychPlaced = false;
  const triptychState = () => triptychPlaced
    ? triptychQuest.state : localTriptych;
  const triptychNow = () => triptychPlaced ? triptychQuest.world.time
    : performance.now() / 1000;
  const triptychCelebrating = () =>
    triptychNow() < triptychState().celebrateUntil;
  const triptychMissed = () =>
    triptychNow() - triptychState().lastMissAt < 1.2;
  // Reassigned once every piece and the board exist.
  let syncTriptych = () => {};
  const triptychSound = soundAt(5.84, -1.6);
  const performTriptych = action => {
    if (action === 'press') triptychSound.press();
    if (triptychPlaced) { entities.perform(triptychQuest, action); return; }
    applyTriptychAction(localTriptych, action, triptychNow());
    syncTriptych();
  };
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
  exhibit('ai-test-moire', () => ({
    target: { x: x + 4.65, z: z + 1.2 }, reach: 1.1,
    name: text('moire', {
      angle: TRIPTYCH_MOIRE_ANGLES[triptychState().moire] }),
    verb: text('moire.verb'),
    run: () => performTriptych('moire')
  }));
  // A magnetic field atlas visualizes the direction of a pair of ideal dipoles.
  // The panel occupies the north-east wall segment beside the spectrum wall.
  const fieldX = 4.15, fieldZ = -5.78;
  box(fieldX, 1.75, fieldZ, 2.3, 1.5, 0.12, frame);
  const fieldPositions = new Float32Array(15 * 9 * 6);
  const fieldGeometry = new THREE.BufferGeometry();
  fieldGeometry.setAttribute('position', new THREE.BufferAttribute(fieldPositions, 3));
  const fieldMaterial = new THREE.LineBasicMaterial({ color: 0x9edce8 });
  const fieldLines = new THREE.LineSegments(fieldGeometry, fieldMaterial);
  fieldLines.position.set(x + fieldX, 1.75, z + fieldZ + 0.08);
  fieldLines.frustumCulled = false;
  group.add(fieldLines);
  const updateField = () => {
    let offset = 0;
    for (let row = -4; row <= 4; row++) {
      for (let col = -7; col <= 7; col++) {
        const u = col * 0.14, v = row * 0.14;
        let bx = 0, by = 0;
        for (const side of [-1, 1]) {
          const dx = u - side * 0.42;
          const r2 = dx * dx + v * v + 0.025;
          const strength = side === 1 && triptychState().field ? -1 : 1;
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
    name: text(triptychState().field ? 'field.opposed' : 'field.aligned'),
    verb: text('field.verb'),
    run: () => performTriptych('field')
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
  const reliefMaterial = new THREE.LineBasicMaterial({ color: 0xf5dc75 });
  relief.add(new THREE.LineSegments(reliefGeometry, reliefMaterial));
  exhibit('ai-test-perspective-relief', () => ({
    target: { x: x + reliefX, z: z - 4.65 }, reach: 1.1,
    name: text('relief', {
      angle: TRIPTYCH_RELIEF_ANGLES[triptychState().relief] }),
    verb: text('relief.verb'),
    run: () => performTriptych('relief')
  }));
  // Triptych quest board on the east wall south of the gratings,
  // facing the visitors who stand west of it; the lamp to press
  // sits below it. Each row names the asked setting and ticks
  // when that wall already matches.
  const triptychBoardCanvas = document.createElement('canvas');
  triptychBoardCanvas.width = 384;
  triptychBoardCanvas.height = 512;
  const triptychCtx = triptychBoardCanvas.getContext('2d',
    { willReadFrequently: true });
  const triptychBoardTexture = new THREE.CanvasTexture(triptychBoardCanvas);
  triptychBoardTexture.colorSpace = THREE.SRGBColorSpace;
  const drawTriptychBoard = () => {
    const state = triptychState();
    const target = triptychTarget(state.round);
    const matched = triptychMatched(state);
    const mark = ok => ok ? ' \\u2713' : '';
    triptychCtx.fillStyle = 'rgba(32, 49, 59, 0.96)';
    triptychCtx.fillRect(0, 0, 384, 512);
    triptychCtx.strokeStyle = triptychCelebrating() ? '#ffd95e' : '#9edce8';
    triptychCtx.lineWidth = 6;
    triptychCtx.strokeRect(8, 8, 368, 496);
    triptychCtx.textAlign = 'center';
    triptychCtx.fillStyle = '#ffffff';
    triptychCtx.font = 'bold 30px sans-serif';
    triptychCtx.fillText(text('triptychBoard.title'), 192, 56, 350);
    triptychCtx.font = '28px sans-serif';
    const rows = [
      [text('triptychBoard.moire', {
        angle: TRIPTYCH_MOIRE_ANGLES[target.moire],
        mark: mark(matched.moire) }), matched.moire],
      [text('triptychBoard.field', {
        state: text(target.field
          ? 'triptychBoard.opposed' : 'triptychBoard.aligned'),
        mark: mark(matched.field) }), matched.field],
      [target.relief === null
        ? text('triptychBoard.reliefFree')
        : text('triptychBoard.relief', {
          angle: TRIPTYCH_RELIEF_ANGLES[target.relief],
          mark: mark(matched.relief) }), matched.relief]
    ];
    rows.forEach(([label, ok], i) => {
      triptychCtx.fillStyle = ok ? '#ffd95e' : '#cdd8f5';
      triptychCtx.fillText(label, 192, 140 + i * 62, 350);
    });
    triptychCtx.font = '26px sans-serif';
    triptychCtx.fillStyle = '#cdd8f5';
    triptychCtx.fillText(text('triptychBoard.progress',
      { round: state.round + 1, clears: state.clears }), 192, 356, 350);
    triptychCtx.font = 'bold 23px sans-serif';
    triptychCtx.fillStyle = triptychCelebrating() ? '#ffd95e'
      : triptychMissed() ? '#ff9a8a' : '#ffe0b2';
    triptychCtx.fillText(triptychCelebrating() ? text('triptychBoard.cleared')
      : triptychMissed() ? text('triptychBoard.missed')
        : text('triptychBoard.hint'), 192, 446, 350);
    triptychBoardTexture.needsUpdate = true;
  };
  const triptychBoardZ = -1.6;
  box(5.84, 1.5, triptychBoardZ, 0.08, 1.36, 1.02, frame);
  const triptychBoard = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.27),
    new THREE.MeshBasicMaterial({ map: triptychBoardTexture }));
  triptychBoard.position.set(x + 5.79, 1.5, z + triptychBoardZ);
  triptychBoard.rotation.y = -Math.PI / 2;
  group.add(triptychBoard);
  const triptychLamp = new THREE.MeshBasicMaterial({ color: 0xf5dc75 });
  box(5.84, 0.62, triptychBoardZ, 0.12, 0.38, 0.34, frame);
  box(5.76, 0.62, triptychBoardZ, 0.06, 0.22, 0.24, triptychLamp);
  let shownTriptychCelebrating = false;
  let shownTriptychMissed = false;
  syncTriptych = () => {
    triptychSound.watch(triptychState().clears, triptychState().misses);
    shownTriptychCelebrating = triptychCelebrating();
    shownTriptychMissed = triptychMissed();
    const state = triptychState();
    const matched = triptychMatched(state);
    const gold = 0xffd95e;
    rotatingGrating.rotation.x =
      TRIPTYCH_MOIRE_ANGLES[state.moire] * Math.PI / 180;
    gratingMaterial.color.setHex(matched.moire ? gold : 0x9edce8);
    updateField();
    fieldMaterial.color.setHex(matched.field ? gold : 0x9edce8);
    relief.rotation.y =
      TRIPTYCH_RELIEF_ANGLES[state.relief] * Math.PI / 180;
    reliefMaterial.color.setHex(matched.relief ? gold : 0xf5dc75);
    triptychLamp.color.setHex(shownTriptychCelebrating ? gold
      : shownTriptychMissed ? 0xe03a2f : 0xf5dc75);
    drawTriptychBoard();
  };
  if (entities) {
    entities.place('ai-test-room.triptych-quest', triptychQuest, {
      prompts: false, onChange: () => syncTriptych()
    });
    triptychPlaced = true;
  }
  exhibit('ai-test-triptych-lamp', () => ({
    target: { x: x + 4.65, z: z + triptychBoardZ }, reach: 0.85,
    name: text('triptychLamp'), verb: text('triptychLamp.verb'),
    run: () => performTriptych('press')
  }));
  const triptychPosition = { x: x + 5.84, z: z + triptychBoardZ };
  const triptychActive = () => group.visible && isNearby(triptychPosition);
  hooks.on('frame', () => {
    if (!triptychActive()) return;
    if (triptychCelebrating() !== shownTriptychCelebrating ||
        triptychMissed() !== shownTriptychMissed) syncTriptych();
  }, { active: triptychActive });
  syncTriptych();
  // A phase portrait turns the existing harmonograph into a visitor-controlled
  // drawing: freeze the motion and advance its phase in deliberate steps.
  const phaseControlZ = drawingZ + 1.45;
  box(-5.84, 1.25, phaseControlZ, 0.12, 0.38, 0.48, frame);
  box(-5.75, 1.25, phaseControlZ, 0.06, 0.22, 0.32, phaseLamp);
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
  const aliasMaterial = new THREE.LineBasicMaterial({ color: 0xf5dc75 });
  aliasWheel.add(new THREE.LineSegments(aliasGeometry, aliasMaterial));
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
  const aliasQuest = new AliasQuest();
  const localAlias = { mode: 0, anchorAt: performance.now() / 1000,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  let aliasPlaced = false;
  const aliasState = () => aliasPlaced ? aliasQuest.state : localAlias;
  const aliasNow = () => aliasPlaced ? aliasQuest.world.time
    : performance.now() / 1000;
  const aliasCelebrating = () => aliasNow() < aliasState().celebrateUntil;
  const aliasMissed = () => aliasNow() - aliasState().lastMissAt < 1.2;
  const updateAlias = () => {
    const angles = aliasAngles(aliasState(), aliasNow());
    aliasWheel.rotation.x = angles.sampled;
    aliasReference.rotation.x = angles.reference;
  };
  // Quest board on the partition north of the wheel, facing the
  // visitors who stand west of it; the lamp to press sits between
  // the board and the wheel.
  const aliasBoardCanvas = document.createElement('canvas');
  aliasBoardCanvas.width = 384;
  aliasBoardCanvas.height = 512;
  const actx = aliasBoardCanvas.getContext('2d', { willReadFrequently: true });
  const aliasBoardTexture = new THREE.CanvasTexture(aliasBoardCanvas);
  aliasBoardTexture.colorSpace = THREE.SRGBColorSpace;
  const drawAliasBoard = () => {
    const state = aliasState();
    const target = aliasTarget(state.round);
    actx.fillStyle = 'rgba(32, 49, 59, 0.96)';
    actx.fillRect(0, 0, 384, 512);
    actx.strokeStyle = aliasCelebrating() ? '#ffd95e' : '#f5dc75';
    actx.lineWidth = 6;
    actx.strokeRect(8, 8, 368, 496);
    actx.textAlign = 'center';
    actx.fillStyle = '#ffffff';
    actx.font = 'bold 30px sans-serif';
    actx.fillText(text('aliasBoard.title'), 192, 52, 350);
    // The target tilt itself: the eight spokes as they should
    // stand when the lamp is pressed.
    actx.strokeStyle = aliasCelebrating() ? '#ffd95e' : '#f5dc75';
    actx.lineWidth = 5;
    for (let i = 0; i < 8; i++) {
      const angle = target.tilt + i * Math.PI / 4;
      actx.beginPath();
      actx.moveTo(192 + 24 * Math.sin(angle), 176 - 24 * Math.cos(angle));
      actx.lineTo(192 + 86 * Math.sin(angle), 176 - 86 * Math.cos(angle));
      actx.stroke();
    }
    actx.font = '26px sans-serif';
    actx.fillStyle = '#ffe0b2';
    actx.fillText(text('aliasBoard.target', {
      mode: text('wheel.' + (target.mode + 1)),
      tilt: Math.round(target.tilt * 180 / Math.PI) }), 192, 306, 350);
    actx.fillStyle = '#cdd8f5';
    actx.fillText(text('aliasBoard.current', {
      mode: text('wheel.' + (state.mode + 1)) +
        (state.mode === target.mode ? ' \u2713' : '') }), 192, 350, 350);
    actx.fillText(text('aliasBoard.progress',
      { round: state.round + 1, clears: state.clears }), 192, 394, 350);
    actx.font = 'bold 24px sans-serif';
    actx.fillStyle = aliasCelebrating() ? '#ffd95e'
      : aliasMissed() ? '#ff9a8a' : '#ffe0b2';
    actx.fillText(aliasCelebrating() ? text('aliasBoard.cleared')
      : aliasMissed() ? text('aliasBoard.missed')
        : text('aliasBoard.hint'), 192, 462, 350);
    aliasBoardTexture.needsUpdate = true;
  };
  const aliasBoardZ = aliasZ - 2.3;
  box(aliasX, 1.5, aliasBoardZ, 0.08, 1.36, 1.02, frame);
  const aliasBoard = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.27),
    new THREE.MeshBasicMaterial({ map: aliasBoardTexture }));
  aliasBoard.position.set(x + aliasX - 0.05, 1.5, z + aliasBoardZ);
  aliasBoard.rotation.y = -Math.PI / 2;
  group.add(aliasBoard);
  const aliasLampZ = aliasZ - 1.53;
  const aliasLamp = new THREE.MeshBasicMaterial({ color: 0xf5dc75 });
  box(aliasX, 1.25, aliasLampZ, 0.12, 0.38, 0.34, frame);
  box(aliasX - 0.08, 1.25, aliasLampZ, 0.06, 0.22, 0.24, aliasLamp);
  let shownAliasCelebrating = false;
  let shownAliasMissed = false;
  const aliasSound = soundAt(aliasX, aliasZ);
  const applyAlias = () => {
    aliasSound.watch(aliasState().clears, aliasState().misses);
    shownAliasCelebrating = aliasCelebrating();
    shownAliasMissed = aliasMissed();
    aliasMaterial.color.setHex(shownAliasCelebrating ? 0xffd95e : 0xf5dc75);
    aliasLamp.color.setHex(shownAliasCelebrating ? 0xffd95e
      : shownAliasMissed ? 0xe03a2f : 0xf5dc75);
    updateAlias();
    drawAliasBoard();
  };
  const performAlias = action => {
    if (action === 'press') aliasSound.press();
    if (aliasPlaced) { entities.perform(aliasQuest, action); return; }
    applyAliasAction(localAlias, action, aliasNow());
    applyAlias();
  };
  if (entities) {
    entities.place('ai-test-room.alias-quest', aliasQuest, {
      prompts: false, onChange: applyAlias
    });
    aliasPlaced = true;
  }
  exhibit('ai-test-motion-aliasing', () => ({
    target: { x: x + 16.65, z: z + aliasZ }, reach: 0.85,
    name: text('wheel', { mode: text('wheel.' + (aliasState().mode + 1)) }),
    verb: text('wheel.verb'),
    run: () => performAlias('mode')
  }));
  exhibit('ai-test-alias-lamp', () => ({
    target: { x: x + 16.65, z: z + aliasLampZ }, reach: 0.85,
    name: text('aliasLamp'), verb: text('aliasLamp.verb'),
    run: () => performAlias('press')
  }));
  const aliasPosition = { x: x + aliasX, z: z + aliasZ };
  const aliasActive = () => group.visible && isNearby(aliasPosition);
  hooks.on('frame', () => {
    if (!aliasActive()) return;
    if (aliasCelebrating() !== shownAliasCelebrating ||
        aliasMissed() !== shownAliasMissed) { applyAlias(); return; }
    updateAlias();
  }, { active: aliasActive });
  applyAlias();
  // A cellular automaton tapestry grows a pattern from a single
  // seed, generation by generation, and is a quest: match the
  // board's pattern and press as it reaches the asked generation.
  // The south-west wall is clear of the entrance and circulation;
  // the quest board hangs east of the tapestry on the same wall,
  // under the botanical frieze, with the seed and press lamps
  // below it.
  const tapestryX = -4.35, tapestryZ = 5.78;
  box(tapestryX, 1.65, tapestryZ, 2.5, 1.5, 0.12, frame);
  const cell = 0.073;
  const tapestryPoints = new Float32Array(
    TAPESTRY_WIDTH * TAPESTRY_HEIGHT * 6);
  const tapestryGeometry = new THREE.BufferGeometry();
  tapestryGeometry.setAttribute('position',
    new THREE.BufferAttribute(tapestryPoints, 3));
  const tapestryMaterial = new THREE.LineBasicMaterial({ color: 0x9edce8 });
  const tapestry = new THREE.LineSegments(tapestryGeometry, tapestryMaterial);
  tapestry.position.set(x + tapestryX, 1.65, z + tapestryZ - 0.08);
  tapestry.frustumCulled = false;
  group.add(tapestry);
  // Every generation of a rule from a seed offset, top row first.
  const tapestryRows = (rule, seedOffset) => {
    const rows = [];
    let row = new Uint8Array(TAPESTRY_WIDTH);
    row[Math.floor(TAPESTRY_WIDTH / 2) + seedOffset] = 1;
    for (let j = 0; j < TAPESTRY_HEIGHT; j++) {
      rows.push(row);
      const next = new Uint8Array(TAPESTRY_WIDTH);
      for (let i = 0; i < TAPESTRY_WIDTH; i++) {
        const neighborhood = ((row[i - 1] || 0) << 2) |
          (row[i] << 1) | (row[i + 1] || 0);
        next[i] = (TAPESTRY_RULES[rule] >> neighborhood) & 1;
      }
      row = next;
    }
    return rows;
  };
  const tapestryQuest = new TapestryQuest();
  const localTapestry = { rule: 0, seed: 0,
    anchorAt: performance.now() / 1000,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  let tapestryPlaced = false;
  const tapestryState = () => tapestryPlaced
    ? tapestryQuest.state : localTapestry;
  const tapestryNow = () => tapestryPlaced ? tapestryQuest.world.time
    : performance.now() / 1000;
  const tapestryCelebrating = () =>
    tapestryNow() < tapestryState().celebrateUntil;
  const tapestryMissed = () =>
    tapestryNow() - tapestryState().lastMissAt < 1.2;
  const seedLabel = seedOffset =>
    seedOffset > 0 ? '+' + seedOffset : '' + seedOffset;
  // Segment count at the end of each generation, so growth is
  // revealed by draw range alone.
  let tapestryRowEnds = [];
  let tapestryShownKey = '';
  let shownGeneration = 0;
  const rebuildTapestry = () => {
    const state = tapestryState();
    tapestryShownKey = state.rule + ':' + state.seed;
    let count = 0;
    tapestryRowEnds = tapestryRows(state.rule, state.seed).map((row, j) => {
      for (let i = 0; i < TAPESTRY_WIDTH; i++) {
        if (!row[i]) continue;
        const u = (i - (TAPESTRY_WIDTH - 1) / 2) * cell;
        const v = ((TAPESTRY_HEIGHT - 1) / 2 - j) * cell;
        tapestryPoints.set([u - cell * 0.38, v, 0, u + cell * 0.38, v, 0],
          count * 6);
        count++;
      }
      return count;
    });
    tapestryGeometry.attributes.position.needsUpdate = true;
  };
  const revealTapestry = () => {
    shownGeneration = tapestryCelebrating() ? TAPESTRY_HEIGHT
      : tapestryGeneration(tapestryState(), tapestryNow());
    tapestryGeometry.setDrawRange(0,
      tapestryRowEnds[shownGeneration - 1] * 2);
  };
  // Quest board east of the tapestry, facing the visitors who
  // stand north of it; the green seed lamp and gold press lamp
  // sit below it.
  const tapestryBoardCanvas = document.createElement('canvas');
  tapestryBoardCanvas.width = 384;
  tapestryBoardCanvas.height = 512;
  const tctx = tapestryBoardCanvas.getContext('2d',
    { willReadFrequently: true });
  const tapestryBoardTexture = new THREE.CanvasTexture(tapestryBoardCanvas);
  tapestryBoardTexture.colorSpace = THREE.SRGBColorSpace;
  const drawTapestryBoard = () => {
    const state = tapestryState();
    const target = tapestryTarget(state.round);
    tctx.fillStyle = 'rgba(32, 49, 59, 0.96)';
    tctx.fillRect(0, 0, 384, 512);
    tctx.strokeStyle = tapestryCelebrating() ? '#ffd95e' : '#9edce8';
    tctx.lineWidth = 6;
    tctx.strokeRect(8, 8, 368, 496);
    tctx.textAlign = 'center';
    tctx.fillStyle = '#ffffff';
    tctx.font = 'bold 30px sans-serif';
    tctx.fillText(text('tapestryBoard.title'), 192, 52, 350);
    // The target pattern itself, with the asked generation
    // underlined in gold.
    const mini = 9, miniX = 192 - TAPESTRY_WIDTH * mini / 2, miniY = 76;
    tctx.fillStyle = tapestryCelebrating() ? '#ffd95e' : '#9edce8';
    tapestryRows(target.rule, target.seed).forEach((row, j) => {
      for (let i = 0; i < TAPESTRY_WIDTH; i++)
        if (row[i]) tctx.fillRect(miniX + i * mini, miniY + j * mini,
          mini - 2, mini - 2);
    });
    tctx.fillStyle = '#ffd95e';
    tctx.fillRect(miniX, miniY + target.row * mini - 3,
      TAPESTRY_WIDTH * mini, 3);
    tctx.font = '26px sans-serif';
    tctx.fillStyle = '#ffe0b2';
    tctx.fillText(text('tapestryBoard.target', {
      rule: TAPESTRY_RULES[target.rule], seed: seedLabel(target.seed),
      row: target.row }), 192, 262, 350);
    tctx.fillStyle = '#cdd8f5';
    tctx.fillText(text('tapestryBoard.current', {
      rule: TAPESTRY_RULES[state.rule] +
        (state.rule === target.rule ? ' \u2713' : ''),
      seed: seedLabel(state.seed) +
        (state.seed === target.seed ? ' \u2713' : '') }), 192, 306, 350);
    tctx.fillText(text('tapestryBoard.progress',
      { round: state.round + 1, clears: state.clears }), 192, 350, 350);
    tctx.font = 'bold 22px sans-serif';
    tctx.fillStyle = tapestryCelebrating() ? '#ffd95e'
      : tapestryMissed() ? '#ff9a8a' : '#ffe0b2';
    tctx.fillText(tapestryCelebrating() ? text('tapestryBoard.cleared')
      : tapestryMissed() ? text('tapestryBoard.missed')
        : text('tapestryBoard.hint'), 192, 432, 350);
    tapestryBoardTexture.needsUpdate = true;
  };
  const tapestryBoardX = -2.1;
  box(tapestryBoardX, 1.32, tapestryZ, 0.98, 1.3, 0.08, frame);
  const tapestryBoard = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.2),
    new THREE.MeshBasicMaterial({ map: tapestryBoardTexture }));
  tapestryBoard.position.set(x + tapestryBoardX, 1.32, z + tapestryZ - 0.05);
  tapestryBoard.rotation.y = Math.PI;
  group.add(tapestryBoard);
  const tapestrySeedLamp = new THREE.MeshBasicMaterial({ color: 0x6de4b2 });
  const tapestryPressLamp = new THREE.MeshBasicMaterial({ color: 0xf5dc75 });
  box(tapestryBoardX - 0.3, 0.52, tapestryZ - 0.04, 0.34, 0.2, 0.08, frame);
  box(tapestryBoardX - 0.3, 0.52, tapestryZ - 0.1, 0.24, 0.12, 0.04,
    tapestrySeedLamp);
  box(tapestryBoardX + 0.3, 0.52, tapestryZ - 0.04, 0.34, 0.2, 0.08, frame);
  box(tapestryBoardX + 0.3, 0.52, tapestryZ - 0.1, 0.24, 0.12, 0.04,
    tapestryPressLamp);
  let shownTapestryCelebrating = false;
  let shownTapestryMissed = false;
  const tapestrySound = soundAt(tapestryX, tapestryZ);
  const applyTapestry = () => {
    tapestrySound.watch(tapestryState().clears, tapestryState().misses);
    shownTapestryCelebrating = tapestryCelebrating();
    shownTapestryMissed = tapestryMissed();
    const state = tapestryState();
    if (tapestryShownKey !== state.rule + ':' + state.seed)
      rebuildTapestry();
    tapestryMaterial.color.setHex(
      shownTapestryCelebrating ? 0xffd95e : 0x9edce8);
    tapestryPressLamp.color.setHex(shownTapestryCelebrating ? 0xffd95e
      : shownTapestryMissed ? 0xe03a2f : 0xf5dc75);
    revealTapestry();
    drawTapestryBoard();
  };
  const performTapestry = action => {
    if (action === 'press') tapestrySound.press();
    if (tapestryPlaced) { entities.perform(tapestryQuest, action); return; }
    applyTapestryAction(localTapestry, action, tapestryNow());
    applyTapestry();
  };
  if (entities) {
    entities.place('ai-test-room.tapestry-quest', tapestryQuest, {
      prompts: false, onChange: applyTapestry
    });
    tapestryPlaced = true;
  }
  exhibit('ai-test-cellular-tapestry', () => ({
    target: { x: x + tapestryX, z: z + 4.65 }, reach: 1.0,
    name: text('tapestry', {
      rule: TAPESTRY_RULES[tapestryState().rule],
      seed: seedLabel(tapestryState().seed) }),
    verb: text('tapestry.verb'),
    run: () => performTapestry('rule')
  }));
  exhibit('ai-test-tapestry-seed', () => ({
    target: { x: x + tapestryBoardX - 0.3, z: z + 4.9 }, reach: 0.85,
    name: text('tapestrySeed', { seed: seedLabel(tapestryState().seed) }),
    verb: text('tapestrySeed.verb'),
    run: () => performTapestry('seed')
  }));
  exhibit('ai-test-tapestry-lamp', () => ({
    target: { x: x + tapestryBoardX + 0.3, z: z + 4.9 }, reach: 0.85,
    name: text('tapestryLamp'), verb: text('tapestryLamp.verb'),
    run: () => performTapestry('press')
  }));
  const tapestryPosition = { x: x + tapestryX, z: z + tapestryZ };
  const tapestryActive = () => group.visible && isNearby(tapestryPosition);
  hooks.on('frame', () => {
    if (!tapestryActive()) return;
    if (tapestryCelebrating() !== shownTapestryCelebrating ||
        tapestryMissed() !== shownTapestryMissed) {
      applyTapestry();
      return;
    }
    if (tapestryGeneration(tapestryState(), tapestryNow()) !==
        shownGeneration) revealTapestry();
  }, { active: tapestryActive });
  applyTapestry();
  // The resonance sculpture: orbiting rings whose speed and colour
  // follow the standing wave's harmonic, and a quest to press the
  // lamp as the travelling orb passes a gate at the asked harmonic.
  const orbit = new THREE.Group();
  orbit.position.copy(sculpture.position);
  // Yaw outside tilt, so the orb stays at gate height all the way
  // around instead of bobbing above and below the gates.
  orbit.rotation.order = 'YXZ';
  group.add(orbit);
  const ringMaterial = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9 + i * 0.14, 0.018, 8, 48), ringMaterial);
    ring.rotation.set(i * Math.PI / 3, i * Math.PI / 4, 0);
    orbit.add(ring);
  }
  const orbMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), orbMaterial);
  orb.position.set(1.18, 0, 0);
  orbit.add(orb);
  const gateMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (let i = 0; i < 4; i++) {
    const gate = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), gateMaterial);
    gate.position.set(x + 1.18 * Math.cos(i * Math.PI / 2), 1.5,
      z - 1.18 * Math.sin(i * Math.PI / 2));
    group.add(gate);
  }
  const modes = [0x75d9e8, 0xf5bd68, 0xc4a5ff];
  const resonanceCelebrating = () =>
    waveNow() < waveState().resonanceCelebrateUntil;
  const resonanceMissed = () =>
    waveNow() - waveState().resonanceLastMissAt < 1.2;
  const updateOrbit = () => {
    const angles = resonanceAngles(waveState(), waveNow());
    orbit.rotation.y = angles.yaw;
    orbit.rotation.x = angles.tilt;
  };
  // Quest board south-east of the sculpture, facing the visitors
  // who arrive from the entrance; the lamp to press is under it.
  const resonanceBoardCanvas = document.createElement('canvas');
  resonanceBoardCanvas.width = 384;
  resonanceBoardCanvas.height = 512;
  const rctx = resonanceBoardCanvas.getContext('2d', { willReadFrequently: true });
  const resonanceBoardTexture = new THREE.CanvasTexture(resonanceBoardCanvas);
  resonanceBoardTexture.colorSpace = THREE.SRGBColorSpace;
  const drawResonanceBoard = () => {
    const state = waveState();
    const target = resonanceTarget(state.resonanceRound);
    rctx.fillStyle = 'rgba(32, 49, 59, 0.96)';
    rctx.fillRect(0, 0, 384, 512);
    rctx.strokeStyle = resonanceCelebrating() ? '#ffd95e' : '#75d9e8';
    rctx.lineWidth = 6;
    rctx.strokeRect(8, 8, 368, 496);
    rctx.textAlign = 'center';
    rctx.fillStyle = '#ffffff';
    rctx.font = 'bold 30px sans-serif';
    rctx.fillText(text('resonanceBoard.title'), 192, 52, 350);
    // The orbit from above: four gates and the travelling orb.
    rctx.strokeStyle = resonanceCelebrating() ? '#ffd95e' : '#75d9e8';
    rctx.lineWidth = 4;
    rctx.beginPath();
    rctx.arc(192, 176, 82, 0, Math.PI * 2);
    rctx.stroke();
    rctx.fillStyle = '#ffffff';
    for (let i = 0; i < 4; i++) {
      rctx.beginPath();
      rctx.arc(192 + 82 * Math.cos(i * Math.PI / 2),
        176 + 82 * Math.sin(i * Math.PI / 2), 9, 0, Math.PI * 2);
      rctx.fill();
    }
    rctx.fillStyle = resonanceCelebrating() ? '#ffd95e' : '#ffe0b2';
    rctx.beginPath();
    rctx.arc(192, 176, 20, 0, Math.PI * 2);
    rctx.fill();
    rctx.font = '26px sans-serif';
    rctx.fillStyle = '#ffe0b2';
    rctx.fillText(text('resonanceBoard.target',
      { harmonic: target.harmonic + 1 }), 192, 306, 350);
    rctx.fillStyle = '#cdd8f5';
    rctx.fillText(text('resonanceBoard.current', {
      harmonic: state.harmonic + 1,
      state: state.harmonic === target.harmonic ? ' \u2713' : '' }), 192, 350, 350);
    rctx.fillText(text('resonanceBoard.progress', {
      round: state.resonanceRound + 1, clears: state.resonanceClears }),
      192, 394, 350);
    rctx.font = 'bold 24px sans-serif';
    rctx.fillStyle = resonanceCelebrating() ? '#ffd95e'
      : resonanceMissed() ? '#ff9a8a' : '#ffe0b2';
    rctx.fillText(resonanceCelebrating() ? text('resonanceBoard.cleared')
      : resonanceMissed() ? text('resonanceBoard.missed')
        : text('resonanceBoard.hint'), 192, 462, 350);
    resonanceBoardTexture.needsUpdate = true;
  };
  const resonanceBoardX = 1.75, resonanceBoardZ = 1.35;
  box(resonanceBoardX, 1.35, resonanceBoardZ, 1.02, 1.36, 0.08, frame);
  box(resonanceBoardX, 0.34, resonanceBoardZ, 0.1, 0.68, 0.1, trim);
  const resonanceBoard = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.27),
    new THREE.MeshBasicMaterial({ map: resonanceBoardTexture }));
  resonanceBoard.position.set(x + resonanceBoardX, 1.35, z + resonanceBoardZ + 0.05);
  group.add(resonanceBoard);
  colliders.push({ minX: x + resonanceBoardX - 0.51,
    maxX: x + resonanceBoardX + 0.51,
    minZ: z + resonanceBoardZ - 0.06, maxZ: z + resonanceBoardZ + 0.06,
    topY: 2.03 });
  const resonanceLamp = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  box(resonanceBoardX, 0.52, resonanceBoardZ + 0.1, 0.34, 0.2, 0.08, frame);
  box(resonanceBoardX, 0.52, resonanceBoardZ + 0.16, 0.24, 0.12, 0.04,
    resonanceLamp);
  let shownResonanceCelebrating = false;
  let shownResonanceMissed = false;
  // The sculpture and standing wave share a resonance setting: the harmonic
  // determines the orbit speed and the sculpture's colour identifies the mode.
  const applyResonance = () => {
    resonanceSound.watch(waveState().resonanceClears,
      waveState().resonanceMisses);
    shownResonanceCelebrating = resonanceCelebrating();
    shownResonanceMissed = resonanceMissed();
    const color = modes[waveState().harmonic];
    ringMaterial.color.setHex(shownResonanceCelebrating ? 0xffd95e : color);
    orbMaterial.color.setHex(shownResonanceCelebrating ? 0xffd95e : 0xffffff);
    gateMaterial.color.setHex(shownResonanceCelebrating ? 0xffd95e : 0xffffff);
    resonanceLamp.color.setHex(shownResonanceCelebrating ? 0xffd95e
      : shownResonanceMissed ? 0xe03a2f : color);
    display.color.setHex(color);
    sculpture.material.color.setHex(color);
    wave.material.color.setHex(waveCelebrating() ? 0xffd95e : color);
    updateOrbit();
    drawResonanceBoard();
  };
  const target = { x, z: z + 1.15 };
  exhibit('ai-test-resonance', () => ({
    target, reach: 1.5,
    name: text('resonance', { harmonic: waveState().harmonic + 1 }),
    verb: text('resonance.verb'),
    run: () => performWave('harmonic')
  }));
  exhibit('ai-test-resonance-lamp', () => ({
    target: { x: x + resonanceBoardX, z: z + resonanceBoardZ + 0.7 },
    reach: 0.85,
    name: text('resonanceLamp'), verb: text('resonanceLamp.verb'),
    run: () => performWave('resonancePress')
  }));
  resonanceSync = applyResonance;
  resonanceSync();
  const orbitPosition = { x: sculpture.position.x, z: sculpture.position.z };
  const orbitActive = () => group.visible && isNearby(orbitPosition);
  hooks.on('frame', () => {
    if (!orbitActive()) return;
    if (resonanceCelebrating() !== shownResonanceCelebrating ||
        resonanceMissed() !== shownResonanceMissed) { applyResonance(); return; }
    updateOrbit();
  }, { active: orbitActive });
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
