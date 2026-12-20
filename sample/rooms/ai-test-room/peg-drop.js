import * as THREE from 'three';
import { roomPoint } from './layout.js';
import { pegBoardTexture } from './texture-utils.js';

// Peg Drop: a game on a standing pegboard. Visitors choose a drop point with Aim, then Drop
// releases a marble that bounces through the pegs into one of seven slots. Each drop costs one coin
// and the slot pays its value back. With no coins left and nothing in play, Drop refills the purse.
const W = 1.6;
const H = 1.8;
const BASE_Y = 0.3;
const SLOT_H = 0.18;
const PEG_R = 0.035;
const MARBLE_R = 0.05;
const GRAVITY = 5.5;
const RESTITUTION = 0.4;
const SUB_STEPS = 4;
const MAX_IN_PLAY = 3;
const START_COINS = 10;
const SLOTS = [0, 1, 2, 0, 2, 1, 0];
const SLOT_NOTES = [196, 246.94, 293.66, 392, 293.66, 246.94, 196];
const DROP_POINTS = [-0.6, -0.3, 0, 0.3, 0.6];

export function installPegDrop({ x, z, group, box, material, wood, exhibit, hooks }) {
  const spot = roomPoint('H', -3.2, -4.6);
  const bx = x + spot.x, bz = z + spot.z;
  const slotW = W / SLOTS.length;
  const slotU = i => -W / 2 + (i + 0.5) * slotW;

  // Pegs in alternating rows: seven in even rows, six in odd rows.
  const pegs = [];
  const rowGap = (H - 0.2 - SLOT_H - 0.15) / 7;
  for (let r = 0; r < 7; r++) {
    const v = H - 0.2 - r * rowGap;
    const even = r % 2 === 0;
    for (let k = 0; k < (even ? 7 : 6); k++) {
      pegs.push({ u: (even ? k - 3 : k - 2.5) * 0.22, v });
    }
  }

  // Board face: felt with painted slot values, framed in wood.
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

  // Brass pegs, one instanced mesh.
  const pegGeo = new THREE.CylinderGeometry(PEG_R, PEG_R, 0.05, 10);
  pegGeo.rotateX(Math.PI / 2);
  const pegMesh = new THREE.InstancedMesh(
    pegGeo,
    new THREE.MeshStandardMaterial({ color: 0xd8c27a, metalness: 0.8, roughness: 0.3 }),
    pegs.length
  );
  const dummy = new THREE.Object3D();
  pegs.forEach((p, i) => {
    dummy.position.set(bx + p.u, BASE_Y + p.v, bz + 0.025);
    dummy.updateMatrix();
    pegMesh.setMatrixAt(i, dummy.matrix);
  });
  group.add(pegMesh);

  // Slot dividers and the glow strip at the bottom of each slot, which flashes on landing.
  for (let i = 0; i <= SLOTS.length; i++) {
    box(spot.x - W / 2 + i * slotW, BASE_Y + SLOT_H / 2, spot.z + 0.02, 0.012, SLOT_H, 0.05, material(0x8a7340));
  }
  const slotLights = SLOTS.map((_, i) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(slotW - 0.03, 0.03, 0.03),
      new THREE.MeshStandardMaterial({ color: 0x335544, emissive: 0x66ffaa, emissiveIntensity: 0 })
    );
    mesh.position.set(bx + slotU(i), BASE_Y + 0.02, bz + 0.04);
    group.add(mesh);
    return mesh;
  });

  // Scoreboard above the board.
  const scoreCanvas = document.createElement('canvas');
  scoreCanvas.width = 512;
  scoreCanvas.height = 160;
  const sctx = scoreCanvas.getContext('2d');
  const scoreTexture = new THREE.CanvasTexture(scoreCanvas);
  const scoreboard = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.28),
    new THREE.MeshBasicMaterial({ map: scoreTexture, side: THREE.DoubleSide })
  );
  scoreboard.position.set(bx, BASE_Y + H + 0.26, bz + 0.01);
  group.add(scoreboard);

  let coins = START_COINS;
  let best = START_COINS;
  let aim = 2;
  let last = null;
  const marbles = [];
  const flashes = SLOTS.map(() => 0);

  // Drop-point marker: a small glowing bead above the board that moves with Aim.
  const marker = new THREE.Mesh(
    new THREE.SphereGeometry(MARBLE_R * 0.8, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xffe2a0 })
  );
  marker.position.set(bx + DROP_POINTS[aim], BASE_Y + H + 0.03, bz + 0.05);
  group.add(marker);

  const drawScore = () => {
    sctx.fillStyle = 'rgba(20, 24, 32, 0.92)';
    sctx.fillRect(0, 0, 512, 160);
    sctx.strokeStyle = '#7fe0b0';
    sctx.lineWidth = 6;
    sctx.strokeRect(8, 8, 496, 144);
    sctx.textAlign = 'center';
    sctx.fillStyle = '#ffffff';
    sctx.font = 'bold 40px sans-serif';
    sctx.fillText(`Coins ${coins}   Best ${best}`, 256, 62);
    sctx.fillStyle = '#7fe0b0';
    sctx.font = '26px sans-serif';
    const lastText = last ? `Last: slot ${last.slot + 1} (+${last.value})` : 'Aim, then Drop';
    sctx.fillText(`Aim ${aim + 1}   ${lastText}`, 256, 104);
    sctx.fillStyle = '#9fb3c8';
    sctx.font = '20px sans-serif';
    sctx.fillText('Peg Drop · by Claude Haiku 5.5', 256, 142);
    scoreTexture.needsUpdate = true;
  };

  // Sound: a short bell whose pitch depends on the slot.
  let audio = null;
  const bell = freq => {
    audio ??= new AudioContext();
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

  const drop = () => {
    if (coins === 0) {
      if (marbles.length === 0) {
        coins = START_COINS;
        last = null;
        drawScore();
        bell(523.25);
      }
      return;
    }
    if (marbles.length >= MAX_IN_PLAY) return;
    coins -= 1;
    const mesh = new THREE.Mesh(marbleGeo, marbleMat);
    group.add(mesh);
    marbles.push({ u: DROP_POINTS[aim], v: H - 0.02, vu: (Math.random() - 0.5) * 0.08, vy: 0, age: 0, mesh });
    drawScore();
  };

  // One physics substep: gravity, walls, and bounces off pegs. Returns true when the marble lands.
  const advance = (m, h) => {
    m.vy -= GRAVITY * h;
    m.u += m.vu * h;
    m.v += m.vy * h;
    if (m.u < -W / 2 + MARBLE_R) {
      m.u = -W / 2 + MARBLE_R;
      m.vu = Math.abs(m.vu) * 0.5;
    } else if (m.u > W / 2 - MARBLE_R) {
      m.u = W / 2 - MARBLE_R;
      m.vu = -Math.abs(m.vu) * 0.5;
    }
    const minD = PEG_R + MARBLE_R;
    for (const p of pegs) {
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
        m.vu += (Math.random() - 0.5) * 0.3;
        m.vy *= 0.92;
      }
    }
    return m.v <= SLOT_H + MARBLE_R || m.age > 12;
  };

  const landed = m => {
    const slot = Math.min(SLOTS.length - 1, Math.max(0, Math.floor((m.u + W / 2) / slotW)));
    const value = SLOTS[slot];
    coins += value;
    best = Math.max(best, coins);
    last = { slot, value };
    flashes[slot] = 1;
    bell(SLOT_NOTES[slot]);
    group.remove(m.mesh);
  };

  hooks.on('frame', dt => {
    if (!group.visible) return;
    const step = Math.min(dt, 0.05);
    const h = step / SUB_STEPS;
    let changed = false;
    for (let i = marbles.length - 1; i >= 0; i--) {
      const m = marbles[i];
      m.age += step;
      let done = false;
      for (let s = 0; s < SUB_STEPS && !done; s++) done = advance(m, h);
      if (done) {
        landed(m);
        marbles.splice(i, 1);
        changed = true;
      } else {
        m.mesh.position.set(bx + m.u, BASE_Y + m.v, bz + 0.05);
      }
    }
    if (changed) drawScore();
    flashes.forEach((f, i) => {
      flashes[i] = Math.max(0, f - step * 1.5);
      slotLights[i].material.emissiveIntensity = flashes[i] * 2.5;
    });
  });
  drawScore();

  // Controls on pedestals in front of the board.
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
    verb: coins === 0 && marbles.length === 0 ? 'Refill' : 'Drop',
    run: drop,
  }));
}
