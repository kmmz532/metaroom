import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
import * as THREE from 'three';
import { roomPoint } from './layout.js';
import { pegBoardTexture } from './texture-utils.js';
import { aiRoomBounds, registerAiGame } from './ai-game-presence.js';
import {
  AI_ID, createMarble, DROP_POINTS, H, MARBLE_R, PEG_R, PEGS, PegMatch, SLOT_H, SLOT_W, SLOTS, slotU, stepMarble, TICK, W
} from './peg-match.js';

// Peg Drop: a turn-based game on a standing pegboard. Each turn, the player on turn picks a drop
// point with Aim and presses Drop. The marble bounces through the pegs into one of seven slots, and
// the slot's value is added to that player's score. Players with a multiplayer room share turns with
// the host's seed; the AI (when enabled) takes its turns on the host.
//
// PegMatch holds the rules, and context.entities shares its state. Every screen runs the same
// fixed-step physics from the same seed, so each marble falls the same way everywhere.

const BASE_Y = 0.3;
const AI_DELAY = 1.2;
// The AI must stand at the board for its turn. If it does not come within this time, the match ends.
const AI_GIVE_UP = 20;
const SLOT_NOTES = [196, 246.94, 293.66, 392, 293.66, 246.94, 196];

export function installPegDrop({ host, x, z, group, box, material, wood, exhibit, hooks, partitions, colliders, entities }) {
  const spot = roomPoint('H', -3.2, -4.6);
  const bx = x + spot.x, bz = z + spot.z;

  const mp = () => host.plugins.get('multiplayer');
  const ai = () => host.plugins.get('ai-companion');
  const connected = () => mp()?.isConnected?.() === true;
  const isHost = () => !connected() || mp().isHost();
  const aiActive = () => ai()?.isEnabled?.() === true && ai()?.isAuto?.() === true;
  const label = id => (id === entities.selfId ? 'You'
    : id === AI_ID ? ai()?.participant?.()?.name ?? 'MetAI'
      : mp()?.memberLabel?.(id) ?? id);

  // ---- Board ----------------------------------------------------------------
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H),
    new THREE.MeshStandardMaterial({
      map: pegBoardTexture({ values: SLOTS, slotH: SLOT_H, width: W, height: H }),
      roughness: 0.9,
    })
  );
  face.position.set(bx, BASE_Y + H / 2, bz - 0.01);
  group.add(face);
  box(spot.x - W / 2 - 0.03, BASE_Y + H / 2, spot.z - 0.02, 0.06, H + 0.12, 0.06, wood);
  box(spot.x + W / 2 + 0.03, BASE_Y + H / 2, spot.z - 0.02, 0.06, H + 0.12, 0.06, wood);
  box(spot.x, BASE_Y + H + 0.03, spot.z - 0.02, W + 0.12, 0.06, 0.06, wood);
  box(spot.x, BASE_Y - 0.03, spot.z - 0.02, W + 0.12, 0.06, 0.08, wood);

  const pegGeo = new THREE.CylinderGeometry(PEG_R, PEG_R, 0.05, 10);
  pegGeo.rotateX(Math.PI / 2);
  const pegMesh = new THREE.InstancedMesh(
    pegGeo,
    new THREE.MeshStandardMaterial({ color: 0xd8c27a, metalness: 0.8, roughness: 0.3 }),
    PEGS.length
  );
  const dummy = new THREE.Object3D();
  PEGS.forEach((p, i) => {
    dummy.position.set(bx + p.u, BASE_Y + p.v, bz + 0.025);
    dummy.updateMatrix();
    pegMesh.setMatrixAt(i, dummy.matrix);
  });
  group.add(pegMesh);

  for (let i = 0; i <= SLOTS.length; i++) {
    box(spot.x - W / 2 + i * SLOT_W, BASE_Y + SLOT_H / 2, spot.z + 0.02, 0.012, SLOT_H, 0.05, material(0x8a7340));
  }
  const slotLights = SLOTS.map((_, i) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(SLOT_W - 0.03, 0.03, 0.03),
      new THREE.MeshStandardMaterial({ color: 0x335544, emissive: 0x66ffaa, emissiveIntensity: 0 })
    );
    mesh.position.set(bx + slotU(i), BASE_Y + 0.02, bz + 0.04);
    group.add(mesh);
    return mesh;
  });

  // Drop-point marker: a glowing bead above the board. Green on your turn, grey otherwise.
  const markerMat = new THREE.MeshBasicMaterial({ color: 0x888888 });
  const marker = new THREE.Mesh(new THREE.SphereGeometry(MARBLE_R * 0.8, 12, 8), markerMat);
  group.add(marker);

  // Scoreboard above the board.
  const scoreCanvas = document.createElement('canvas');
  scoreCanvas.width = 512;
  scoreCanvas.height = 160;
  const sctx = scoreCanvas.getContext('2d', { willReadFrequently: true });
  const scoreTexture = new THREE.CanvasTexture(scoreCanvas);
  const scoreboard = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.28),
    new THREE.MeshBasicMaterial({ map: scoreTexture, side: THREE.DoubleSide })
  );
  scoreboard.position.set(bx, BASE_Y + H + 0.26, bz + 0.01);
  group.add(scoreboard);

  // Nameplate beside the board, credited to the model that wrote this exhibit.
  const plateCanvas = document.createElement('canvas');
  plateCanvas.width = 512;
  plateCanvas.height = 160;
  const pctx = plateCanvas.getContext('2d', { willReadFrequently: true });
  pctx.fillStyle = 'rgba(20, 24, 32, 0.9)';
  pctx.fillRect(0, 0, 512, 160);
  pctx.strokeStyle = '#7fe0b0';
  pctx.lineWidth = 6;
  pctx.strokeRect(8, 8, 496, 144);
  pctx.textAlign = 'center';
  pctx.fillStyle = '#ffffff';
  pctx.font = 'bold 36px sans-serif';
  pctx.fillText('Peg Drop', 256, 64);
  pctx.fillStyle = '#7fe0b0';
  pctx.font = '24px sans-serif';
  pctx.fillText('by Claude Haiku 5.5', 256, 116);
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.6, 0.19),
    new THREE.MeshBasicMaterial({ map: staticCanvasTexture(plateCanvas), side: THREE.DoubleSide })
  );
  plate.position.set(bx - W / 2 - 0.42, 0.95, bz + 0.02);
  group.add(plate);

  // ---- Match state ----------------------------------------------------------
  const match = new PegMatch();
  let aim = 2;
  let lastResult = null; // { slot, value }
  let marbles = [];
  const flashes = SLOTS.map(() => 0);
  let tickAccumulator = 0;
  let aiWait = 0;
  let aiAbsent = 0;

  // A score appears when its marble lands.
  const shownScore = id => marbles.reduce((sum, m) => sum - (m.id === id ? SLOTS[m.slot] : 0), match.state.scores[id]);
  const statusText = () => {
    const { players, scores } = match.state;
    if (!players.length) return 'Press Drop to start';
    if (match.turn !== null) return match.turn === entities.selfId ? 'Your turn' : `${label(match.turn)}'s turn`;
    if (marbles.length) return 'Last marble';
    const top = Math.max(...players.map(id => scores[id]));
    const winners = players.filter(id => scores[id] === top);
    return winners.length === 1 ? `Game over: ${label(winners[0])} wins` : 'Game over: draw';
  };

  const drawScore = () => {
    sctx.fillStyle = 'rgba(20, 24, 32, 0.92)';
    sctx.fillRect(0, 0, 512, 160);
    sctx.strokeStyle = '#7fe0b0';
    sctx.lineWidth = 6;
    sctx.strokeRect(8, 8, 496, 144);
    sctx.textAlign = 'center';
    sctx.fillStyle = '#ffffff';
    sctx.font = 'bold 34px sans-serif';
    sctx.fillText(statusText(), 256, 50);
    sctx.fillStyle = '#7fe0b0';
    sctx.font = '24px sans-serif';
    const { players } = match.state;
    const scoreLine = players.map(id => `${label(id)} ${shownScore(id)}`).join('   ');
    sctx.fillText(scoreLine, 256, 92);
    sctx.fillStyle = '#9fb3c8';
    sctx.font = '22px sans-serif';
    const turnLine = players.length ? `Turn ${Math.min(match.dropped + 1, match.total)}/${match.total}` : `Aim ${aim + 1}`;
    const resultLine = lastResult ? `Last: slot ${lastResult.slot + 1} (+${lastResult.value})` : '';
    sctx.fillText(resultLine ? `${turnLine}  ·  ${resultLine}` : turnLine, 256, 128);
    scoreTexture.needsUpdate = true;
  };

  // ---- Sound and visuals ----------------------------------------------------
  let audio = null;
  const bell = freq => {
    if (typeof globalThis.AudioContext !== 'function') return;
    audio ??= new globalThis.AudioContext();
    const t = audio.currentTime;
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.2, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + 1);
  };
  const marbleGeo = new THREE.SphereGeometry(MARBLE_R, 16, 12);
  const marbleMat = new THREE.MeshStandardMaterial({ color: 0xe85d75, roughness: 0.2, metalness: 0.1 });
  // AI marbles are violet, so a visitor can see the AI is the one dropping.
  const aiMarbleMat = new THREE.MeshStandardMaterial({ color: 0xb58cff, roughness: 0.2, metalness: 0.1, emissive: 0x3a1f66 });

  // ---- Turn flow ------------------------------------------------------------
  let seenDrop = 0;
  const refresh = () => {
    const { last } = match.state;
    if (!last) {
      for (const m of marbles) group.remove(m.mesh);
      marbles = [];
      lastResult = null;
    } else if (last.n !== seenDrop) {
      seenDrop = last.n;
      // A player who has just joined does not see an old marble fall.
      if (match.world.time - last.at < 2 && group.visible) {
        const mesh = new THREE.Mesh(marbleGeo, last.id === AI_ID ? aiMarbleMat : marbleMat);
        group.add(mesh);
        marbles.push(Object.assign(createMarble(last.aim, last.seed), { id: last.id, slot: last.slot, mesh }));
      }
    }
    markerMat.color.setHex(match.turn === entities.selfId ? 0x7fe0b0 : match.turn === AI_ID ? 0xb58cff : 0x888888);
    drawScore();
  };

  const landed = m => {
    lastResult = { slot: m.slot, value: SLOTS[m.slot] };
    flashes[m.slot] = 1;
    bell(SLOT_NOTES[m.slot]);
    group.remove(m.mesh);
    drawScore();
  };

  entities.place('ai-test-room.peg-drop', match, { position: { x: bx, y: 0, z: bz + 0.85 }, prompts: false, onChange: refresh });

  const aiTurn = () => isHost() && match.turn === AI_ID;
  // ---- Frame ----------------------------------------------------------------
  hooks.on('frame', dt => {
    // Clamp resumed/background-tab frames so physics and turn timers advance smoothly.
    const step = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.05);
    // The AI takes its turn on the host once it is standing at the board.
    if (aiTurn()) {
      if (aiPresence.present()) {
        aiWait += step;
        aiAbsent = 0;
      } else {
        aiAbsent += step;
        if (aiAbsent >= AI_GIVE_UP) entities.perform(match, 'end');
      }
      if (aiWait >= AI_DELAY) {
        aiWait = 0;
        entities.perform(match, 'dropForAI');
      }
    } else {
      aiWait = 0;
      aiAbsent = 0;
    }
    if (!group.visible) return;
    // Physics runs in fixed ticks, so every client lands marbles in the same slot.
    tickAccumulator += step;
    while (tickAccumulator >= TICK) {
      tickAccumulator -= TICK;
      for (let i = marbles.length - 1; i >= 0; i--) {
        const m = marbles[i];
        if (stepMarble(m)) {
          marbles.splice(i, 1);
          landed(m);
        }
      }
    }
    for (const m of marbles) m.mesh.position.set(bx + m.u, BASE_Y + m.v, bz + 0.05);

    flashes.forEach((f, i) => {
      flashes[i] = Math.max(0, f - step * 1.5);
      slotLights[i].material.emissiveIntensity = flashes[i] * 2.5;
    });
  }, { active: () => aiTurn() || (group.visible && (marbles.length > 0 || flashes.some(Boolean))) });

  marker.position.set(bx + DROP_POINTS[aim], BASE_Y + H + 0.03, bz + 0.05);
  drawScore();

  // The companion (in auto mode) walks to the front of the board and stands there for its turns.
  const aiPresence = registerAiGame(host, 'ai-test-peg-drop', {
    active: () => group.visible && isHost() && aiActive() && match.turn !== null && match.state.players.includes(AI_ID),
    goal: { x: bx, z: bz + 1.1 },
    face: { x: bx, z: bz },
    order: () => (match.turn === AI_ID ? 'follow' : 'wait'),
    bounds: aiRoomBounds(x, z),
    boxes: () => [...partitions, ...colliders],
  });

  // ---- Controls -------------------------------------------------------------
  for (const dx of [-0.35, 0.35]) box(spot.x + dx, 0.4, spot.z + 0.85, 0.3, 0.8, 0.3, wood);
  exhibit('ai-test-peg-drop-aim', () => ({
    target: { x: bx - 0.35, z: bz + 0.85 },
    reach: 0.9,
    name: 'Peg Drop',
    verb: 'Aim',
    run: () => {
      aim = (aim + 1) % DROP_POINTS.length;
      marker.position.x = bx + DROP_POINTS[aim];
      drawScore();
    },
  }));
  exhibit('ai-test-peg-drop-drop', () => ({
    target: { x: bx + 0.35, z: bz + 0.85 },
    reach: 0.9,
    name: 'Peg Drop',
    verb: match.turn === null ? 'Start' : match.turn === entities.selfId ? 'Drop' : 'Wait',
    run: () => {
      // The AI takes a seat only while this room is visible, which is the same rule its turns follow.
      if (match.turn === null) entities.perform(match, 'start', { ai: isHost() && aiActive() && group.visible });
      else if (match.turn === entities.selfId) entities.perform(match, 'drop', aim);
    },
  }));
}
