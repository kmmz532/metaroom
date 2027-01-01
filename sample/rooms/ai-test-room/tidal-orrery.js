import * as THREE from 'three';
import { EntityObject } from 'metaroom/world/entity/entity-object.js';
import { roomPoint } from './layout.js';
import { createQuestSound } from './quest-sound.js';

const MODES = [
  { rate: 0.78, swell: 0.08, tint: 0x57d8e8 },
  { rate: 0.52, swell: 0.16, tint: 0xffbf70 },
  { rate: 1.08, swell: 0.23, tint: 0xc1a3ff },
];

const ORBITS = [
  { radius: 0.64, tilt: [Math.PI / 2, 0.12, 0.08], speed: 0.78, color: 0x64dce8 },
  { radius: 0.86, tilt: [0.86, 0.5, -0.2], speed: -0.52, color: 0xffc879 },
  { radius: 1.08, tilt: [-0.68, 0.9, 0.18], speed: 0.34, color: 0xc4a8ff },
];

// Tidal quest: the board southwest of the orrery asks for a tidal
// rhythm (and, from the second round, a rotation direction).
// Set those with the buttons on the base, then press the ripple
// button at the moment the core swells fullest (high tide, shown
// on the board's gauge); that clears the round with gold rings
// and the next round accepts a narrower moment. Mode, direction,
// phase, round and progress are this entity, shared by everyone:
// the phase is derived from the shared anchor instead of local
// frame accumulation, so every screen sees the same beads at the
// same place (they used to drift apart per visitor, and switching
// rhythm jumped the swell). Changing rhythm or direction carries
// the current phase over, so the orrery never jumps.
export const TIDAL_CELEBRATE_SECONDS = 8;
// A press in the first moments after changing rhythm or direction
// only ripples: the swell may already sit at high tide, and
// judging at once would clear the round before any tide was
// watched in the new setting.
export const TIDAL_MIN_RUN_SECONDS = 0.8;

// Deterministic target for a round. The rhythm steps by two each
// round, so it always changes and a clear cannot instantly clear
// the next round too; the direction is free in the first round
// and asked from the second. The first target differs from the
// untouched orrery.
export function tidalTarget(round) {
  return {
    mode: (round * 2 + 1) % MODES.length,
    forward: round < 1 ? null : round % 2 === 0
  };
}

// How full the swell must be at the press, as sin(phase). Early
// rounds forgive a wide moment; later rounds ask for a tighter
// one, but never below a pressable window.
export function tidalThreshold(round) {
  return Math.min(0.92, 0.70 + round * 0.03);
}

export function tidalPhase(state, now) {
  const direction = state.forward ? 1 : -1;
  return state.basePhase +
    direction * MODES[state.mode].rate * Math.max(0, now - state.anchorAt);
}

// -1 is low tide, 1 is high tide. The core's breathing and the
// board's gauge both read this, so what visitors see swell is
// exactly what the press judges.
export function tidalSwell(state, now) {
  return Math.sin(tidalPhase(state, now) * 1.4);
}

// Which asked settings already match, for the ticks on the board.
// A direction that is not asked counts as matching.
export function tidalMatched(state) {
  const target = tidalTarget(state.round);
  return {
    mode: state.mode === target.mode,
    forward: target.forward === null || state.forward === target.forward
  };
}

export function tidalMatches(state, now) {
  const matched = tidalMatched(state);
  return matched.mode && matched.forward &&
    now - state.anchorAt >= TIDAL_MIN_RUN_SECONDS &&
    tidalSwell(state, now) >= tidalThreshold(state.round);
}

// One shared tidal operation: 'mode' cycles the rhythm,
// 'direction' reverses the rotation, 'press' sends the ripple
// and judges the tide. Returns true only on a clear.
export function applyTidalAction(state, action, now) {
  if (action === 'mode' || action === 'direction') {
    // Carry the phase across the change so nothing jumps.
    state.basePhase = tidalPhase(state, now);
    state.anchorAt = now;
    if (action === 'mode') state.mode = (state.mode + 1) % MODES.length;
    else state.forward = !state.forward;
  } else if (action === 'press') {
    state.lastPressAt = now;
    if (!tidalMatches(state, now)) {
      state.misses++;
      state.lastMissAt = now;
      return false;
    }
    state.clears++;
    state.round++;
    state.celebrateUntil = now + TIDAL_CELEBRATE_SECONDS;
    return true;
  } else return false;
  return false;
}

export class TidalQuest extends EntityObject {
  static state = { mode: 0, forward: true, basePhase: 0, anchorAt: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, lastPressAt: -999,
    celebrateUntil: 0 };
  static actions = {
    mode: { reach: Infinity },
    direction: { reach: Infinity },
    press: { reach: Infinity }
  };
  mode() { applyTidalAction(this.state, 'mode', this.world.time); }
  direction() { applyTidalAction(this.state, 'direction', this.world.time); }
  press() { applyTidalAction(this.state, 'press', this.world.time); }
}

export function installTidalOrrery({ x, z, group, material, exhibit, hooks, text, colliders, nameplate, entities, frame, host, isNearby = () => true }) {
  // A室の東寄り。中央彫刻・壁面展示・通路から距離を取った配置。
  const site = roomPoint('A', 3.0, -1.6);
  const cx = x + site.x;
  const cz = z + site.z;
  const root = new THREE.Group();
  root.position.set(cx, 0, cz);
  group.add(root);

  const addMesh = (geometry, mat, parent = root) => {
    const mesh = new THREE.Mesh(geometry, mat);
    parent.add(mesh);
    return mesh;
  };

  // 低い台座は通行を妨げない範囲で衝突判定へ登録する。
  const baseMat = material(0x172c3a);
  addMesh(new THREE.CylinderGeometry(0.78, 0.9, 0.28, 48), baseMat).position.y = 0.16;
  const brass = new THREE.MeshStandardMaterial({
    color: 0xb48b55, metalness: 0.72, roughness: 0.34,
    emissive: 0x4a2d12, emissiveIntensity: 0.22,
  });
  const baseRim = addMesh(new THREE.TorusGeometry(0.76, 0.025, 8, 64), brass);
  baseRim.rotation.x = Math.PI / 2;
  baseRim.position.y = 0.31;
  const innerRim = addMesh(new THREE.TorusGeometry(0.52, 0.012, 6, 64), brass);
  innerRim.rotation.x = Math.PI / 2;
  innerRim.position.y = 0.315;

  const stemMat = material(0x708a91);
  const stem = addMesh(new THREE.CylinderGeometry(0.045, 0.075, 1.12, 12), stemMat);
  stem.position.y = 0.86;
  const collar = addMesh(new THREE.TorusGeometry(0.13, 0.025, 8, 24), brass);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.38;

  const orrery = new THREE.Group();
  orrery.position.y = 1.72;
  root.add(orrery);
  const coreMaterial = new THREE.MeshStandardMaterial({
    color: MODES[0].tint, emissive: MODES[0].tint,
    emissiveIntensity: 0.52, metalness: 0.16, roughness: 0.24,
  });
  const core = addMesh(new THREE.IcosahedronGeometry(0.34, 2), coreMaterial, orrery);
  const haloMaterial = new THREE.MeshBasicMaterial({
    color: 0x9beeff, transparent: true, opacity: 0.22,
    side: THREE.DoubleSide, depthWrite: false,
  });
  const halo = addMesh(new THREE.SphereGeometry(0.43, 24, 16), haloMaterial, orrery);

  const beadGeometry = new THREE.SphereGeometry(0.052, 12, 8);
  const orbitStates = [];
  for (const [index, config] of ORBITS.entries()) {
    const plane = new THREE.Group();
    plane.rotation.set(...config.tilt);
    orrery.add(plane);

    const ringMaterial = new THREE.MeshStandardMaterial({
      color: config.color, metalness: 0.62, roughness: 0.3,
      emissive: config.color, emissiveIntensity: 0.28,
      transparent: true, opacity: 0.86,
    });
    addMesh(new THREE.TorusGeometry(config.radius, 0.012, 8, 96), ringMaterial, plane);

    const spinner = new THREE.Group();
    plane.add(spinner);
    const beadMaterial = new THREE.MeshStandardMaterial({
      color: config.color, emissive: config.color,
      emissiveIntensity: 0.65, metalness: 0.2, roughness: 0.22,
    });
    const beads = [];
    for (let beadIndex = 0; beadIndex < 8; beadIndex++) {
      const angle = beadIndex * Math.PI * 2 / 8 + index * 0.19;
      const bead = addMesh(beadGeometry, beadMaterial, spinner);
      bead.position.set(config.radius * Math.cos(angle), config.radius * Math.sin(angle), 0);
      beads.push({ mesh: bead, angle });
    }
    orbitStates.push({ config, plane, spinner, ringMaterial, beads, phase: index * 1.7 });
  }

  // ひと押しで広がる、薄い潮紋。押した時刻を共有するので全員の画面で広がる。
  const rippleMaterial = new THREE.MeshBasicMaterial({
    color: 0x83eaff, transparent: true, opacity: 0,
    side: THREE.DoubleSide, depthWrite: false,
  });
  const ripple = addMesh(new THREE.TorusGeometry(0.58, 0.012, 6, 80), rippleMaterial, orrery);
  ripple.rotation.x = Math.PI / 2;

  const buttonGeometry = new THREE.SphereGeometry(0.095, 16, 10);
  const modeButtonMaterial = new THREE.MeshStandardMaterial({
    color: MODES[0].tint, emissive: MODES[0].tint, emissiveIntensity: 0.38,
  });
  const directionButtonMaterial = new THREE.MeshStandardMaterial({
    color: 0xf4c46d, emissive: 0x8b5a20, emissiveIntensity: 0.35,
  });
  const pulseButtonMaterial = new THREE.MeshStandardMaterial({
    color: 0x8feaff, emissive: 0x167b9a, emissiveIntensity: 0.35,
  });
  const controls = [
    addMesh(buttonGeometry, modeButtonMaterial),
    addMesh(buttonGeometry, directionButtonMaterial),
    addMesh(buttonGeometry, pulseButtonMaterial),
  ];
  controls[0].position.set(-0.48, 0.39, 0.69);
  controls[1].position.set(0, 0.39, 0.78);
  controls[2].position.set(0.48, 0.39, 0.69);

  // 作者プレートは台座の手前側に配置。
  nameplate(site.x, 0.48, site.z + 0.9, 0, 'Sakana AI\nFugu Max 1.0');

  colliders.push({
    minX: cx - 0.9, maxX: cx + 0.9,
    minZ: cz - 0.9, maxZ: cz + 0.9,
    topY: 0.3,
  });

  // Quest board southwest of the orrery, facing the visitors who
  // stand at the base buttons; the gauge's gold zone is the
  // high-tide moment to press the ripple button.
  const boardGroup = new THREE.Group();
  boardGroup.position.set(-1.65, 0, 1.15);
  boardGroup.rotation.y = 0.6;
  root.add(boardGroup);
  const post = addMesh(new THREE.CylinderGeometry(0.04, 0.05, 0.95, 10), stemMat, boardGroup);
  post.position.set(0, 0.48, -0.05);
  const backing = addMesh(new THREE.BoxGeometry(1.02, 1.36, 0.06),
    frame ?? material(0x182b38), boardGroup);
  backing.position.y = 1.35;
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 384;
  boardCanvas.height = 512;
  const bctx = boardCanvas.getContext('2d', { willReadFrequently: true });
  const boardTexture = new THREE.CanvasTexture(boardCanvas);
  boardTexture.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.27),
    new THREE.MeshBasicMaterial({ map: boardTexture }));
  board.position.set(0, 1.35, 0.035);
  boardGroup.add(board);
  colliders.push({
    minX: cx - 2.1, maxX: cx - 1.2,
    minZ: cz + 0.75, maxZ: cz + 1.55,
    topY: 2.03,
  });

  const quest = new TidalQuest();
  const local = { mode: 0, forward: true, basePhase: 0, anchorAt: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999, lastPressAt: -999,
    celebrateUntil: 0 };
  let placed = false;
  const state = () => placed ? quest.state : local;
  const now = () => placed ? quest.world.time : performance.now() / 1000;
  const celebrating = () => now() < state().celebrateUntil;
  const missed = () => now() - state().lastMissAt < 1.2;
  const perform = action => {
    if (action === 'press') tidalSound.press();
    if (placed) { entities.perform(quest, action); return; }
    applyTidalAction(local, action, now());
    sync();
  };

  const drawBoard = () => {
    const current = state();
    const target = tidalTarget(current.round);
    const matched = tidalMatched(current);
    const mark = ok => ok ? ' ✓' : '';
    bctx.fillStyle = 'rgba(32, 49, 59, 0.96)';
    bctx.fillRect(0, 0, 384, 512);
    bctx.strokeStyle = celebrating() ? '#ffd95e' : '#75d9e8';
    bctx.lineWidth = 6;
    bctx.strokeRect(8, 8, 368, 496);
    bctx.textAlign = 'center';
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 30px sans-serif';
    bctx.fillText(text('tidalBoard.title'), 192, 56, 350);
    bctx.font = '28px sans-serif';
    const rows = [
      [text('tidalBoard.mode', {
        mode: text('tidalOrrery.mode.' + (target.mode + 1)),
        mark: mark(matched.mode) }), matched.mode],
      [target.forward === null
        ? text('tidalBoard.directionFree')
        : text('tidalBoard.direction', {
          direction: text(target.forward
            ? 'tidalOrrery.direction.forward'
            : 'tidalOrrery.direction.reverse'),
          mark: mark(matched.forward) }), matched.forward]
    ];
    rows.forEach(([label, ok], i) => {
      bctx.fillStyle = ok ? '#ffd95e' : '#cdd8f5';
      bctx.fillText(label, 192, 124 + i * 56, 350);
    });
    // Tide gauge: the marker rides the swell, the gold zone at
    // the right end is high tide enough to clear.
    const gaugeX = 52, gaugeW = 280, gaugeY = 252;
    const toX = swell => gaugeX + (swell + 1) / 2 * gaugeW;
    bctx.fillStyle = '#1d3442';
    bctx.fillRect(gaugeX, gaugeY, gaugeW, 26);
    bctx.fillStyle = '#ffd95e';
    bctx.fillRect(toX(tidalThreshold(current.round)), gaugeY,
      gaugeX + gaugeW - toX(tidalThreshold(current.round)), 26);
    const swell = tidalSwell(current, now());
    bctx.fillStyle = '#ffffff';
    bctx.fillRect(toX(swell) - 3, gaugeY - 8, 6, 42);
    bctx.font = '22px sans-serif';
    bctx.fillStyle = '#cdd8f5';
    bctx.textAlign = 'left';
    bctx.fillText(text('tidalBoard.low'), gaugeX, gaugeY + 56);
    bctx.textAlign = 'right';
    bctx.fillText(text('tidalBoard.high'), gaugeX + gaugeW, gaugeY + 56);
    bctx.textAlign = 'center';
    bctx.font = '26px sans-serif';
    bctx.fillStyle = '#cdd8f5';
    bctx.fillText(text('tidalBoard.progress',
      { round: current.round + 1, clears: current.clears }), 192, 372, 350);
    bctx.font = 'bold 23px sans-serif';
    bctx.fillStyle = celebrating() ? '#ffd95e'
      : missed() ? '#ff9a8a' : '#ffe0b2';
    bctx.fillText(celebrating() ? text('tidalBoard.cleared')
      : missed() ? text('tidalBoard.missed')
        : text('tidalBoard.hint'), 192, 446, 350);
    boardTexture.needsUpdate = true;
  };

  let shownCelebrating = false;
  let shownMissed = false;
  const tidalSound = createQuestSound(host, {
    at: [cx, 1.2, cz],
    nearby: () => group.visible && isNearby({ x: cx, z: cz })
  });
  const sync = () => {
    tidalSound.watch(state().clears, state().misses);
    const current = state();
    shownCelebrating = celebrating();
    shownMissed = missed();
    const gold = 0xffd95e;
    modeButtonMaterial.color.setHex(MODES[current.mode].tint);
    modeButtonMaterial.emissive.setHex(MODES[current.mode].tint);
    directionButtonMaterial.color.setHex(current.forward ? 0xf4c46d : 0xe88a9a);
    directionButtonMaterial.emissive.setHex(current.forward ? 0x8b5a20 : 0x8b2639);
    pulseButtonMaterial.color.setHex(shownCelebrating ? gold
      : shownMissed ? 0xe03a2f : 0x8feaff);
    pulseButtonMaterial.emissive.setHex(shownCelebrating ? 0x8b5a20
      : shownMissed ? 0x8b2639 : 0x167b9a);
    coreMaterial.color.setHex(shownCelebrating ? gold : MODES[current.mode].tint);
    coreMaterial.emissive.setHex(shownCelebrating ? gold : MODES[current.mode].tint);
    for (const orbit of orbitStates) {
      orbit.ringMaterial.color.setHex(shownCelebrating ? gold : orbit.config.color);
      orbit.ringMaterial.emissive.setHex(shownCelebrating ? gold : orbit.config.color);
    }
    drawBoard();
  };
  if (entities) {
    entities.place('ai-test-room.tidal-quest', quest, {
      prompts: false, onChange: () => sync()
    });
    placed = true;
  }

  const controlTarget = (offsetX) => ({ x: cx + offsetX, z: cz + 1.03 });
  exhibit('ai-test-tidal-orrery-mode', () => ({
    target: controlTarget(-0.48), reach: 0.9,
    name: text('tidalOrrery.mode', { mode: text('tidalOrrery.mode.' + (state().mode + 1)) }),
    verb: text('tidalOrrery.mode.verb'),
    run: () => perform('mode'),
  }));

  exhibit('ai-test-tidal-orrery-direction', () => ({
    target: controlTarget(0), reach: 0.9,
    name: text('tidalOrrery.direction', {
      direction: text(state().forward ? 'tidalOrrery.direction.forward' : 'tidalOrrery.direction.reverse'),
    }),
    verb: text('tidalOrrery.direction.verb'),
    run: () => perform('direction'),
  }));

  exhibit('ai-test-tidal-orrery-pulse', () => ({
    target: controlTarget(0.48), reach: 0.9,
    name: text('tidalOrrery.pulse'),
    verb: text('tidalOrrery.pulse.verb'),
    run: () => perform('press'),
  }));

  const orreryPosition = { x: cx, z: cz };
  const orreryActive = () => group.visible && isNearby(orreryPosition);
  let lastBoardDrawAt = -1;
  hooks.on('frame', () => {
    if (!orreryActive()) return;
    // Everything derives from the shared phase, so skipping
    // frames while nobody is near loses nothing.
    const current = state();
    const at = now();
    const phase = tidalPhase(current, at);
    const swell = Math.sin(phase * 1.4);

    core.rotation.x = phase * 0.3;
    core.rotation.y = phase * 0.5;
    core.scale.setScalar(1 + 0.055 * swell);
    halo.scale.setScalar(1 + 0.09 * Math.sin(phase * 1.4 - 0.5));
    halo.material.opacity = 0.16 + 0.09 * (0.5 + 0.5 * swell);

    for (const [index, orbit] of orbitStates.entries()) {
      orbit.spinner.rotation.z = phase * orbit.config.speed;
      orbit.ringMaterial.emissiveIntensity = 0.18 + 0.16 * (0.5 + 0.5 * Math.sin(phase + orbit.phase));
      for (const bead of orbit.beads) {
        bead.mesh.position.z = MODES[current.mode].swell *
          Math.sin(phase * (1 + index * 0.12) + bead.angle + orbit.phase);
      }
    }

    const rippleAge = at - current.lastPressAt;
    const rippleLife = rippleAge >= 0
      ? Math.max(0, 1 - rippleAge * 0.72) : 0;
    ripple.scale.setScalar(0.15 + 0.85 * (1 - rippleLife));
    ripple.material.opacity = rippleLife * 0.72;

    if (celebrating() !== shownCelebrating || missed() !== shownMissed) sync();
    else if (at - lastBoardDrawAt > 0.1) {
      lastBoardDrawAt = at;
      drawBoard();
    }
  }, { active: orreryActive });
  sync();
}
