import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
import * as THREE from 'three';
import { roomPoint } from './layout.js';
import { starSkyTexture } from './texture-utils.js';
import { aiRoomBounds, playerNear, registerAiGame } from './ai-game-presence.js';

// Flock Lantern: a hanging cloud of small glowing birds that steer by three simple rules
// (separation, alignment, cohesion) and are pulled toward or pushed away from an attractor.
// Motion only runs while room H is visible.
//
// Game: scatter first to charge the lantern with stardust, then gather while the flock is
// spread wide to harvest it. Wider spreads and quick repeat harvests (combo) pay more.
// Stardust raises the lantern level (faster, warmer-coloured flock); filling level 5 clears
// the sky once and starts a new round, keeping the clear count on the board.
//
// Multiplayer: the host runs the flock and the game, and sends bird positions plus game
// state about eight times a second. Other clients follow those positions. A gather or
// scatter request from any client goes to the host, which scores it. The AI (when enabled)
// gathers or scatters for show and never scores.
const COUNT = 90;
const RADIUS = 0.95;
const CENTER_Y = 1.75;
const MAX_SPEED = 1.4;
const MIN_SPEED = 0.5;
const NOTES = [523.25, 587.33, 659.25, 783.99, 880.0, 987.77];
const STATE_EVERY = 0.125;
const AI_ACT_EVERY = [6, 10];
// Cumulative stardust needed to reach levels 2-5, then to clear the sky.
export const FLOCK_GOALS = [30, 80, 150, 240, 360];
const COMBO_WINDOW = 14;
const LEVEL_TINTS = [
  [0xffe2a0, 0xffb38a, 0xa8e6ff, 0xd7b8ff],
  [0xffe9a8, 0xffc46b, 0x9fe8c0, 0xa8e6ff],
  [0xffd54f, 0xffab40, 0xffe082, 0x80deea],
  [0xffca28, 0xff8f00, 0xfff59d, 0xffccbc],
  [0xfff176, 0xffd600, 0xffffff, 0xffecb3],
];

// Points for one harvest. `spread` is the flock's mean distance from the centre as a
// fraction of the lantern radius (0-1); `combo` counts consecutive quick harvests.
export function flockHarvestPoints(spread, combo) {
  const s = Math.min(1, Math.max(0, Number.isFinite(spread) ? spread : 0));
  const c = Math.min(8, Math.max(0, Math.floor(Number.isFinite(combo) ? combo : 0)));
  return Math.round((2 + 20 * s * s) * (1 + 0.25 * c));
}

export function flockLevel(score) {
  let level = 1;
  for (const goal of FLOCK_GOALS.slice(0, -1)) if (score >= goal) level++;
  return level;
}

export function installFlockLantern({ host, x, z, group, box, material, wood, exhibit, hooks, partitions, colliders, localPlayer, text }) {
  const mp = () => host.plugins.get('multiplayer');
  const ai = () => host.plugins.get('ai-companion');
  const connected = () => mp()?.isConnected?.() === true;
  const isHost = () => !connected() || mp().isHost();
  const aiActive = () => ai()?.isEnabled?.() === true && ai()?.isAuto?.() === true;

  const spot = roomPoint('H', -2.5, 1.5);
  const cx = x + spot.x, cz = z + spot.z;

  // Game state, owned by the host and mirrored to guests for the board.
  const game = { score: 0, combo: 0, clears: 0, charged: false, lastGain: 0, celebrate: 0 };
  let gameClock = 0;
  let lastHarvestAt = -Infinity;

  // Scoreboard on two posts in front of the lantern: title, credit, level, stardust,
  // combo/clears and the next step. Redrawn only when the game state changes.
  const plateCanvas = document.createElement('canvas');
  plateCanvas.width = 640;
  plateCanvas.height = 320;
  const pctx = plateCanvas.getContext('2d', { willReadFrequently: true });
  const plateTexture = new THREE.CanvasTexture(plateCanvas);
  plateTexture.colorSpace = THREE.SRGBColorSpace;
  const drawBoard = () => {
    const level = flockLevel(game.score);
    const goal = FLOCK_GOALS[level - 1];
    pctx.fillStyle = 'rgba(20, 24, 32, 0.92)';
    pctx.fillRect(0, 0, 640, 320);
    pctx.strokeStyle = game.celebrate > 0 ? '#ffd600' : '#ffe2a0';
    pctx.lineWidth = 8;
    pctx.strokeRect(10, 10, 620, 300);
    pctx.textAlign = 'center';
    pctx.fillStyle = '#ffffff';
    pctx.font = 'bold 44px sans-serif';
    pctx.fillText(text('flock.title'), 320, 62);
    pctx.fillStyle = '#ffe2a0';
    pctx.font = '24px sans-serif';
    pctx.fillText('by Claude Haiku 5.5 / Muse', 320, 98);
    pctx.fillStyle = '#ffffff';
    pctx.font = 'bold 40px sans-serif';
    pctx.fillText(text('flock.status', { level, score: game.score, goal }), 320, 158);
    // Progress bar toward the next level (or the clear).
    const prev = level > 1 ? FLOCK_GOALS[level - 2] : 0;
    const ratio = Math.min(1, Math.max(0, (game.score - prev) / (goal - prev)));
    pctx.fillStyle = '#37474f';
    pctx.fillRect(120, 178, 400, 22);
    pctx.fillStyle = '#ffd54f';
    pctx.fillRect(120, 178, 400 * ratio, 22);
    pctx.font = '28px sans-serif';
    pctx.fillStyle = '#b3e5fc';
    pctx.fillText(text('flock.combo', { combo: game.combo, clears: game.clears }), 320, 242);
    pctx.fillStyle = game.charged ? '#a5d6a7' : '#ffccbc';
    pctx.font = 'bold 30px sans-serif';
    const hint = game.celebrate > 0 ? text('flock.cleared')
      : game.lastGain > 0 ? text('flock.gain', { points: game.lastGain })
      : game.charged ? text('flock.hintGather') : text('flock.hintScatter');
    pctx.fillText(hint, 320, 290);
    plateTexture.needsUpdate = true;
  };
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(1.25, 0.625),
    new THREE.MeshBasicMaterial({ map: plateTexture, side: THREE.DoubleSide })
  );
  plate.position.set(cx, 1.08, cz + 1.45);
  group.add(plate);
  for (const side of [-1, 1]) box(spot.x + side * 0.5, 0.4, spot.z + 1.45, 0.07, 0.8, 0.07, wood);
  colliders.push({ minX: cx - 0.65, maxX: cx + 0.65, minZ: cz + 1.38, maxZ: cz + 1.52, topY: 1.4 });

  // Visible pedestals under the two interaction points, so the prompt and the
  // button a visitor sees are the same place. Gather on the left, scatter on the right.
  const pedestal = (side, color, labelKey) => {
    const px = cx + side * 1.2;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.85, 12), wood);
    post.position.set(px, 0.425, cz);
    group.add(post);
    const button = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 20, 14),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.45, roughness: 0.35 })
    );
    button.position.set(px, 0.95, cz);
    group.add(button);
    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 256;
    labelCanvas.height = 96;
    const lctx = labelCanvas.getContext('2d', { willReadFrequently: true });
    lctx.fillStyle = '#182b38';
    lctx.fillRect(0, 0, 256, 96);
    lctx.fillStyle = '#ffffff';
    lctx.font = 'bold 44px sans-serif';
    lctx.textAlign = 'center';
    lctx.textBaseline = 'middle';
    lctx.fillText(text(labelKey), 128, 50, 240);
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.52, 0.195),
      new THREE.MeshBasicMaterial({ map: staticCanvasTexture(labelCanvas), side: THREE.DoubleSide })
    );
    label.position.set(px, 0.62, cz + 0.21);
    group.add(label);
    colliders.push({ minX: px - 0.2, maxX: px + 0.2, minZ: cz - 0.2, maxZ: cz + 0.2, topY: 0.95 });
    return button;
  };
  const gatherButton = pedestal(-1, 0x81c784, 'flock.gather');
  const scatterButton = pedestal(1, 0xffb74d, 'flock.scatter');

  // The brass ring glows while the flock is gathering or scattering.
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xd9b26f, roughness: 0.4, metalness: 0.6, emissive: 0xffb060, emissiveIntensity: 0.1,
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(RADIUS + 0.12, 0.02, 8, 64), ringMat);
  ring.position.set(cx, CENTER_Y, cz);
  ring.rotation.x = Math.PI / 2;
  group.add(ring);
  const cordMat = material(0x2a2a2a);
  // One cord from the top of the ring up to the ceiling hook (hook top sits at y 2.97).
  const cordTop = CENTER_Y + RADIUS + 0.12;
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 6), cordMat);
  cord.position.set(cx, cordTop + 0.07, cz);
  group.add(cord);
  box(spot.x, 2.97, spot.z, 0.2, 0.06, 0.2, wood);

  // Birds: one instanced mesh, each bird a small cone pointing along its velocity.
  const birdGeo = new THREE.ConeGeometry(0.025, 0.1, 5);
  birdGeo.rotateX(Math.PI / 2);
  const birdMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const birds = new THREE.InstancedMesh(birdGeo, birdMat, COUNT);
  // Each bird gets a tint from the current level's palette, so levelling up is
  // visible in the flock itself, not only on the board.
  const applyLevelTint = () => {
    const tints = LEVEL_TINTS[flockLevel(game.score) - 1];
    for (let i = 0; i < COUNT; i++) birds.setColorAt(i, new THREE.Color(tints[i % tints.length]));
    if (birds.instanceColor) birds.instanceColor.needsUpdate = true;
  };
  applyLevelTint();
  group.add(birds);

  // Translucent star-sky shade around the birds, so they glow inside a lantern.
  const shade = new THREE.Mesh(
    new THREE.SphereGeometry(RADIUS, 32, 20),
    new THREE.MeshStandardMaterial({
      map: starSkyTexture(), transparent: true, opacity: 0.3, side: THREE.DoubleSide,
      depthWrite: false, emissive: 0x1a2a4a, emissiveIntensity: 0.6,
    })
  );
  shade.position.set(cx, CENTER_Y, cz);
  group.add(shade);

  const pos = [], vel = [], target = [];
  for (let i = 0; i < COUNT; i++) {
    const r = Math.random() * RADIUS * 0.8;
    const theta = Math.random() * Math.PI * 2, phi = Math.acos(2 * Math.random() - 1);
    const p = new THREE.Vector3(
      cx + r * Math.sin(phi) * Math.cos(theta),
      CENTER_Y + r * Math.cos(phi),
      cz + r * Math.sin(phi) * Math.sin(theta)
    );
    pos.push(p);
    target.push(p.clone());
    vel.push(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.8));
  }

  // Mode: 'free' keeps birds inside the lantern; 'gather' pulls them to the centre; 'scatter' pushes them out.
  let mode = 'free';
  let modeTime = 0;
  let audio = null;
  // One soft note, or a short rising arpeggio for a level-up / clear.
  const chime = (notes = 1) => {
    if (typeof globalThis.AudioContext !== 'function') return;
    audio ??= new globalThis.AudioContext();
    const start = Math.floor(Math.random() * 2);
    for (let i = 0; i < notes; i++) {
      const t = audio.currentTime + i * 0.12;
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = 'sine';
      o.frequency.value = NOTES[Math.min(NOTES.length - 1, start + i)];
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.15, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
      o.connect(g).connect(audio.destination);
      o.start(t);
      o.stop(t + 1.25);
    }
  };

  const broadcastState = () => {
    if (!connected() || !isHost()) return;
    const p = [];
    for (const v of pos) p.push(Math.round(v.x * 100) / 100, Math.round(v.y * 100) / 100, Math.round(v.z * 100) / 100);
    hooks.emit('multiplayer:send', 'flock:state', {
      mode, p,
      game: { score: game.score, combo: game.combo, clears: game.clears, charged: game.charged, lastGain: game.lastGain },
    });
  };

  // Host-side scoring for a visitor's gather/scatter. Scatter charges the lantern;
  // gathering a charged, wide flock harvests stardust. Gathering uncharged pays
  // nothing, and the board says why.
  const scoreAction = next => {
    if (next === 'scatter') {
      game.charged = true;
      game.lastGain = 0;
      drawBoard();
      return;
    }
    if (next !== 'gather') return;
    if (!game.charged) {
      game.lastGain = 0;
      game.combo = 0;
      drawBoard();
      return;
    }
    game.charged = false;
    game.combo = gameClock - lastHarvestAt <= COMBO_WINDOW ? game.combo + 1 : 0;
    lastHarvestAt = gameClock;
    let spread = 0;
    for (const p of pos) spread += p.distanceTo(centre);
    spread = spread / COUNT / RADIUS;
    const before = flockLevel(game.score);
    game.lastGain = flockHarvestPoints(spread, game.combo);
    game.score += game.lastGain;
    if (game.score >= FLOCK_GOALS.at(-1)) {
      game.clears++;
      game.score = 0;
      game.combo = 0;
      game.celebrate = 4;
      chime(6);
    } else if (flockLevel(game.score) > before) {
      chime(flockLevel(game.score));
    }
    applyLevelTint();
    drawBoard();
  };

  // Changes the mode. On a guest the request goes to the host, which scores it and
  // then sends the new state to everyone. `scored` is only for visitor actions.
  const setMode = (next, announce = true, scored = false) => {
    if (scored && isHost()) scoreAction(next);
    if (next === mode) {
      modeTime = 0;
      if (announce && isHost()) broadcastState();
      else if (announce && connected()) hooks.emit('multiplayer:send', 'flock:request', { mode: next });
      return;
    }
    mode = next;
    modeTime = 0;
    if (next !== 'free') chime();
    if (!announce) return;
    if (isHost()) broadcastState();
    else if (connected()) hooks.emit('multiplayer:send', 'flock:request', { mode: next });
  };

  const dummy = new THREE.Object3D();
  const tmp = new THREE.Vector3();
  const centre = new THREE.Vector3(cx, CENTER_Y, cz);

  // Host (and solo play): run the flock.
  const simulate = dt => {
    modeTime += dt;
    gameClock += dt;
    if (game.celebrate > 0) {
      game.celebrate -= dt;
      if (game.celebrate <= 0) drawBoard();
    }
    // Higher levels fly a little faster, so a wide spread is harder to time.
    const maxSpeed = MAX_SPEED + (flockLevel(game.score) - 1) * 0.12;
    const pull = mode === 'gather' ? 1.2 : mode === 'scatter' ? -1.6 : 0.25;
    for (let i = 0; i < COUNT; i++) {
      const p = pos[i], v = vel[i];
      // Separation: move away from very close neighbours. Alignment and cohesion: steer toward the average.
      let sepX = 0, sepY = 0, sepZ = 0, avgX = 0, avgY = 0, avgZ = 0, n = 0;
      for (let j = 0; j < COUNT; j++) {
        if (j === i) continue;
        const q = pos[j];
        const d2 = p.distanceToSquared(q);
        if (d2 < 0.0225) {
          sepX += p.x - q.x; sepY += p.y - q.y; sepZ += p.z - q.z;
        }
        if (d2 < 0.36) {
          avgX += vel[j].x; avgY += vel[j].y; avgZ += vel[j].z;
          n++;
        }
      }
      v.x += sepX * 2.5 * dt; v.y += sepY * 2.5 * dt; v.z += sepZ * 2.5 * dt;
      if (n > 0) {
        v.x += (avgX / n - v.x) * 0.8 * dt;
        v.y += (avgY / n - v.y) * 0.8 * dt;
        v.z += (avgZ / n - v.z) * 0.8 * dt;
      }
      // Pull toward (or away from) the lantern centre, and keep the flock inside the ring's sphere.
      tmp.copy(centre).sub(p);
      v.addScaledVector(tmp, pull * dt);
      const distance = p.distanceTo(centre);
      if (distance > RADIUS && mode !== 'scatter') v.addScaledVector(tmp, 2.0 * dt);

      // Gentle wandering, so the flock never settles completely.
      v.x += Math.sin(modeTime * 1.3 + i) * 0.4 * dt;
      v.z += Math.cos(modeTime * 1.1 + i * 0.7) * 0.4 * dt;

      const speed = v.length();
      if (speed > maxSpeed) v.multiplyScalar(maxSpeed / speed);
      else if (speed < MIN_SPEED) v.multiplyScalar(MIN_SPEED / Math.max(speed, 1e-6));
      p.addScaledVector(v, dt);
    }
    if (mode !== 'free' && modeTime > 2.5) {
      mode = 'free';
      modeTime = 0;
    }
  };

  // Guests: move each bird toward the position the host last sent.
  const follow = dt => {
    const k = Math.min(1, dt * 10);
    for (let i = 0; i < COUNT; i++) {
      pos[i].lerp(target[i], k);
      vel[i].lerp(tmp.subVectors(target[i], pos[i]).multiplyScalar(8), k);
    }
  };

  const render = () => {
    for (let i = 0; i < COUNT; i++) {
      const p = pos[i];
      dummy.position.copy(p);
      dummy.lookAt(p.clone().add(vel[i]));
      dummy.updateMatrix();
      birds.setMatrixAt(i, dummy.matrix);
    }
    birds.instanceMatrix.needsUpdate = true;
  };

  const applyState = data => {
    if (!Array.isArray(data?.p) || data.p.length !== COUNT * 3) return;
    for (let i = 0; i < COUNT; i++) {
      const o = i * 3;
      target[i].set(data.p[o], data.p[o + 1], data.p[o + 2]);
    }
    if (data.game && typeof data.game === 'object') {
      const levelBefore = flockLevel(game.score);
      for (const key of ['score', 'combo', 'clears', 'lastGain'])
        if (Number.isFinite(data.game[key])) game[key] = Math.max(0, Math.floor(data.game[key]));
      game.charged = data.game.charged === true;
      if (flockLevel(game.score) !== levelBefore) applyLevelTint();
      drawBoard();
    }
    setMode(data.mode === 'gather' || data.mode === 'scatter' ? data.mode : 'free', false);
  };

  let stateClock = 0;
  let aiClock = 0;
  let aiNext = 8;
  hooks.on('frame', dt => {
    if (!group.visible) return;
    // Ignore invalid/negative deltas and clamp resumed frames to keep flock motion stable.
    const step = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.05);
    if (connected() && !isHost()) {
      follow(step);
    } else {
      simulate(step);
      if (connected()) {
        stateClock += step;
        if (stateClock >= STATE_EVERY) {
          stateClock = 0;
          broadcastState();
        }
      }
      // The AI only gathers or scatters the flock while it is standing by the lantern.
      if (aiActive() && aiPresence.present()) {
        aiClock += step;
        if (aiClock >= aiNext) {
          aiClock = 0;
          aiNext = AI_ACT_EVERY[0] + Math.random() * (AI_ACT_EVERY[1] - AI_ACT_EVERY[0]);
          setMode(Math.random() < 0.5 ? 'gather' : 'scatter');
        }
      }
    }
    render();
    const ringTarget = game.celebrate > 0 ? 1.6 : mode === 'free' ? 0.1 : 0.9;
    ringMat.emissiveIntensity += (ringTarget - ringMat.emissiveIntensity) * Math.min(1, step * 4);
    // The gather button glows while stardust is charged and waiting to be harvested.
    gatherButton.material.emissiveIntensity = game.charged ? 1.1 : 0.35;
    scatterButton.material.emissiveIntensity = game.charged ? 0.35 : 0.9;
  }, { active: () => group.visible });
  // Start the flock at a varied scatter so the first visit already looks alive.
  simulate(0.016);
  render();
  drawBoard();

  // ---- Network --------------------------------------------------------------
  hooks.on('multiplayer:event', (name, data, { id }) => {
    if (!connected()) return;
    if (isHost()) {
      if (name === 'flock:request' && mp().members().includes(id) && (data?.mode === 'gather' || data?.mode === 'scatter'))
        setMode(data.mode, true, true);
    } else if (id === mp().hostId() && name === 'flock:state') {
      applyState(data);
    }
  });

  // The companion (in auto mode) walks to the front of the lantern and stands there.
  const aiPresence = registerAiGame(host, 'ai-test-flock-lantern', {
    active: () => group.visible && isHost() && aiActive() && playerNear(localPlayer, { x: cx, z: cz }),
    order: () => 'follow',
    goal: { x: cx, z: cz + 1.6 },
    face: { x: cx, z: cz },
    bounds: aiRoomBounds(x, z),
    boxes: () => [...partitions, ...colliders],
  });

  exhibit('ai-test-flock-lantern-gather', () => ({
    target: { x: cx - 1.2, z: cz },
    reach: 0.9,
    name: text('flock.title'),
    verb: game.charged ? text('flock.gatherCharged') : text('flock.gather'),
    run: () => setMode('gather', true, true),
  }));
  exhibit('ai-test-flock-lantern-scatter', () => ({
    target: { x: cx + 1.2, z: cz },
    reach: 0.9,
    name: text('flock.title'),
    verb: text('flock.scatter'),
    run: () => setMode('scatter', true, true),
  }));
}
