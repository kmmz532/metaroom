import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
import * as THREE from 'three';
import { roomPoint } from './layout.js';
import { pegBoardTexture } from './texture-utils.js';
import { aiRoomBounds, registerAiGame } from './ai-game-presence.js';

// Peg Drop: a turn-based game on a standing pegboard. Each turn, the player on turn picks a drop
// point with Aim and presses Drop. The marble bounces through the pegs into one of seven slots, and
// the slot's value is added to that player's score. Players with a multiplayer room share turns with
// the host's seed; the AI (when enabled) takes its turns on the host.
//
// Sync model: the host owns the turn order and the seed. Every client runs the same fixed-step
// physics from the same seed, so each marble lands in the same slot everywhere.

const W = 1.6;
const H = 1.8;
const BASE_Y = 0.3;
const SLOT_H = 0.18;
const PEG_R = 0.035;
const MARBLE_R = 0.05;
const GRAVITY = 5.5;
const RESTITUTION = 0.4;
const TICK = 1 / 240;
const MAX_TICKS = 240 * 12;
const ROUNDS = 5;
const AI_ID = 'ai-companion';
const AI_DELAY = 1.2;
// The AI must stand at the board for its turn. If it does not come within this time, the match ends.
const AI_GIVE_UP = 20;
const SLOTS = [0, 1, 2, 0, 2, 1, 0];
const SLOT_NOTES = [196, 246.94, 293.66, 392, 293.66, 246.94, 196];
const DROP_POINTS = [-0.6, -0.3, 0, 0.3, 0.6];
const SLOT_W = W / SLOTS.length;
const slotU = i => -W / 2 + (i + 0.5) * SLOT_W;
const slotOf = u => Math.min(SLOTS.length - 1, Math.max(0, Math.floor((u + W / 2) / SLOT_W)));

// Pegs in alternating rows: seven in even rows, six in odd rows.
const PEGS = (() => {
  const pegs = [];
  const rowGap = (H - 0.2 - SLOT_H - 0.15) / 7;
  for (let r = 0; r < 7; r++) {
    const v = H - 0.2 - r * rowGap;
    const even = r % 2 === 0;
    for (let k = 0; k < (even ? 7 : 6); k++) pegs.push({ u: (even ? k - 3 : k - 2.5) * 0.22, v });
  }
  return pegs;
})();

// Small seeded generator (mulberry32), so the same seed always gives the same bounces.
function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createMarble(aimIndex, seed) {
  const rand = seededRandom(seed);
  return { u: DROP_POINTS[aimIndex], v: H - 0.02, vu: (rand() - 0.5) * 0.08, vy: 0, ticks: 0, rand };
}

// One fixed physics tick. Returns true once the marble has landed.
function stepMarble(m) {
  m.vy -= GRAVITY * TICK;
  m.u += m.vu * TICK;
  m.v += m.vy * TICK;
  if (m.u < -W / 2 + MARBLE_R) {
    m.u = -W / 2 + MARBLE_R;
    m.vu = Math.abs(m.vu) * 0.5;
  } else if (m.u > W / 2 - MARBLE_R) {
    m.u = W / 2 - MARBLE_R;
    m.vu = -Math.abs(m.vu) * 0.5;
  }
  const minD = PEG_R + MARBLE_R;
  for (const p of PEGS) {
    const dx = m.u - p.u, dy = m.v - p.v;
    const d2 = dx * dx + dy * dy;
    if (d2 >= minD * minD || d2 < 1e-9) continue;
    const d = Math.sqrt(d2);
    const nx = dx / d, ny = dy / d;
    m.u = p.u + nx * minD;
    m.v = p.v + ny * minD;
    const vn = m.vu * nx + m.vy * ny;
    if (vn < 0) {
      m.vu -= (1 + RESTITUTION) * vn * nx;
      m.vy -= (1 + RESTITUTION) * vn * ny;
      m.vu += (m.rand() - 0.5) * 0.3;
      m.vy *= 0.92;
    }
  }
  m.ticks++;
  if (m.v <= SLOT_H + MARBLE_R) {
    m.v = SLOT_H + MARBLE_R;
    return true;
  }
  return m.ticks >= MAX_TICKS;
}

// The seed for one drop in a match, so every drop has its own bounces.
const dropSeed = (matchSeed, seq) => (matchSeed ^ Math.imul(seq + 1, 0x9e3779b1)) >>> 0;

function simulateSlot(aimIndex, seed) {
  const m = createMarble(aimIndex, seed);
  while (!stepMarble(m));
  return slotOf(m.u);
}

const clampAim = value => (Number.isInteger(value) && value >= 0 && value < DROP_POINTS.length ? value : 2);

export function installPegDrop({ host, x, z, group, box, material, wood, exhibit, hooks, partitions, colliders }) {
  const spot = roomPoint('H', -3.2, -4.6);
  const bx = x + spot.x, bz = z + spot.z;

  const mp = () => host.plugins.get('multiplayer');
  const ai = () => host.plugins.get('ai-companion');
  const connected = () => mp()?.isConnected?.() === true;
  const isHost = () => !connected() || mp().isHost();
  const selfId = () => (connected() ? (mp()?.selfId?.() ?? 'local') : 'local');
  const aiActive = () => ai()?.isEnabled?.() === true && ai()?.isAuto?.() === true;
  const label = id => (id === selfId() ? 'You'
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
  let match = null;      // { id, players, seed, seq, total, scores }
  let matchCounter = 0;
  let aim = 2;
  let lastResult = null; // { id, slot, value }
  const marbles = [];
  const flashes = SLOTS.map(() => 0);
  let tickAccumulator = 0;
  let aiWait = 0;
  let aiAbsent = 0;

  const currentId = () => (match && match.seq < match.total ? match.players[match.seq % match.players.length] : null);

  const statusText = () => {
    if (!match) return 'Press Drop to start';
    if (match.seq < match.total) return currentId() === selfId() ? 'Your turn' : `${label(currentId())}'s turn`;
    const top = Math.max(...match.players.map(id => match.scores[id]));
    const winners = match.players.filter(id => match.scores[id] === top);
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
    const scoreLine = match ? match.players.map(id => `${label(id)} ${match.scores[id]}`).join('   ') : '';
    sctx.fillText(scoreLine, 256, 92);
    sctx.fillStyle = '#9fb3c8';
    sctx.font = '22px sans-serif';
    const turnLine = match ? `Turn ${Math.min(match.seq + 1, match.total)}/${match.total}` : `Aim ${aim + 1}`;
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
  const startMatch = (players, seed) => {
    matchCounter++;
    match = {
      id: matchCounter,
      players,
      seed,
      seq: 0,
      total: players.length * ROUNDS,
      scores: Object.fromEntries(players.map(id => [id, 0])),
    };
    lastResult = null;
    drawScore();
  };

  // Host only: begin a new match and tell the other players the seed and order.
  const hostStart = () => {
    if (match && match.seq < match.total) return;
    const players = [...new Set([selfId(), ...(connected() ? mp().members() : [])])];
    // The AI only takes a seat while this room is visible, which is the same rule the AI's turns follow.
    if (aiActive() && group.visible) players.push(AI_ID);
    const seed = (Math.random() * 0xffffffff) >>> 0;
    startMatch(players, seed);
    if (connected()) hooks.emit('multiplayer:send', 'peg-drop:start', { players, seed });
  };

  // Applies one drop on every client. The turn advances here, so the next player can drop
  // while this marble is still falling.
  const applyDrop = (id, aimIndex) => {
    const seq = match.seq;
    match.seq++;
    const m = createMarble(aimIndex, dropSeed(match.seed, seq));
    m.id = id;
    m.matchId = match.id;
    m.mesh = new THREE.Mesh(marbleGeo, id === AI_ID ? aiMarbleMat : marbleMat);
    group.add(m.mesh);
    marbles.push(m);
    drawScore();
  };

  // Host only: accept a drop for the player on turn, and send it to everyone.
  const commitDrop = (id, aimIndex) => {
    if (!match || currentId() !== id) return;
    const seq = match.seq;
    applyDrop(id, aimIndex);
    if (connected()) hooks.emit('multiplayer:send', 'peg-drop:drop', { id, aim: aimIndex, seq });
  };

  // Human press: the host acts directly, and a guest asks the host.
  const requestDrop = () => {
    if (!match || match.seq >= match.total) {
      if (isHost()) hostStart();
      else hooks.emit('multiplayer:send', 'peg-drop:request-start', {});
      return;
    }
    if (currentId() !== selfId()) return;
    if (isHost()) commitDrop(selfId(), aim);
    else hooks.emit('multiplayer:send', 'peg-drop:request-drop', { aim, seq: match.seq });
  };

  // The AI previews each drop point with the same seed and takes the best slot.
  // Ties go to the centre drop point.
  const aiDrop = () => {
    const seed = dropSeed(match.seed, match.seq);
    let best = 2, bestValue = -1;
    DROP_POINTS.forEach((_, i) => {
      const value = SLOTS[simulateSlot(i, seed)];
      if (value > bestValue || (value === bestValue && Math.abs(i - 2) < Math.abs(best - 2))) {
        best = i;
        bestValue = value;
      }
    });
    commitDrop(AI_ID, best);
  };

  // Ends the match early, for example when the AI never came to the board. Guests follow the host.
  const endMatch = () => {
    if (!match || match.seq >= match.total) return;
    match.seq = match.total;
    drawScore();
    if (connected()) hooks.emit('multiplayer:send', 'peg-drop:end', {});
  };

  const landed = m => {
    if (match && m.matchId === match.id) {
      const slot = slotOf(m.u);
      const value = SLOTS[slot];
      match.scores[m.id] += value;
      lastResult = { id: m.id, slot, value };
      flashes[slot] = 1;
      bell(SLOT_NOTES[slot]);
    }
    group.remove(m.mesh);
    drawScore();
  };

  // ---- Network --------------------------------------------------------------
  hooks.on('multiplayer:event', (name, data, { id }) => {
    if (!connected()) return;
    if (isHost()) {
      if (!mp().members().includes(id)) return;
      if (name === 'peg-drop:request-start') hostStart();
      if (name === 'peg-drop:request-drop' && match && data?.seq === match.seq && currentId() === id)
        commitDrop(id, clampAim(data.aim));
    } else if (id === mp().hostId()) {
      if (name === 'peg-drop:start' && Array.isArray(data?.players) && Number.isFinite(data?.seed))
        startMatch(data.players, data.seed >>> 0);
      if (name === 'peg-drop:drop' && match && data?.seq === match.seq)
        applyDrop(data.id, clampAim(data.aim));
      if (name === 'peg-drop:end' && match) {
        match.seq = match.total;
        drawScore();
      }
    }
  });

  // ---- Frame ----------------------------------------------------------------
  hooks.on('frame', dt => {
    if (!group.visible) return;
    // Clamp resumed/background-tab frames so physics and turn timers advance smoothly.
    const step = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.05);
    // Physics runs in fixed ticks, so every client lands marbles in the same slot.
    tickAccumulator += step;
    while (tickAccumulator >= TICK) {
      tickAccumulator -= TICK;
      for (let i = marbles.length - 1; i >= 0; i--) {
        const m = marbles[i];
        if (stepMarble(m)) {
          landed(m);
          marbles.splice(i, 1);
        }
      }
    }
    for (const m of marbles) m.mesh.position.set(bx + m.u, BASE_Y + m.v, bz + 0.05);

    // The AI takes its turn on the host once it is standing at the board.
    if (match && match.seq < match.total && isHost() && currentId() === AI_ID) {
      if (aiPresence.present()) {
        aiWait += step;
        aiAbsent = 0;
      } else {
        aiAbsent += step;
        if (aiAbsent >= AI_GIVE_UP) endMatch();
      }
      if (aiWait >= AI_DELAY) {
        aiWait = 0;
        aiDrop();
      }
    } else {
      aiWait = 0;
      aiAbsent = 0;
    }

    const myTurn = currentId() === selfId();
    markerMat.color.setHex(myTurn ? 0x7fe0b0 : currentId() === AI_ID ? 0xb58cff : 0x888888);
    flashes.forEach((f, i) => {
      flashes[i] = Math.max(0, f - step * 1.5);
      slotLights[i].material.emissiveIntensity = flashes[i] * 2.5;
    });
  }, { active: () => group.visible && (marbles.length > 0 || flashes.some(Boolean) || Boolean(match && match.seq < match.total && isHost() && currentId() === AI_ID)) });

  marker.position.set(bx + DROP_POINTS[aim], BASE_Y + H + 0.03, bz + 0.05);
  drawScore();

  // The companion (in auto mode) walks to the front of the board and stands there for its turns.
  const aiPresence = registerAiGame(host, 'ai-test-peg-drop', {
    active: () => group.visible && isHost() && aiActive() && !!match && match.seq < match.total && match.players.includes(AI_ID),
    goal: { x: bx, z: bz + 1.1 },
    face: { x: bx, z: bz },
    order: () => (currentId() === AI_ID ? 'follow' : 'wait'),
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
  exhibit('ai-test-peg-drop-drop', () => {
    const idle = !match || match.seq >= match.total;
    return {
      target: { x: bx + 0.35, z: bz + 0.85 },
      reach: 0.9,
      name: 'Peg Drop',
      verb: idle ? 'Start' : currentId() === selfId() ? 'Drop' : 'Wait',
      run: requestDrop,
    };
  });
}
