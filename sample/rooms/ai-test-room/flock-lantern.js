import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
import * as THREE from 'three';
import { roomPoint } from './layout.js';
import { starSkyTexture } from './texture-utils.js';
import { aiRoomBounds, playerNear, registerAiGame } from './ai-game-presence.js';

// Flock Lantern: a hanging cloud of small glowing birds that steer by three simple rules
// (separation, alignment, cohesion) and are pulled toward or pushed away from an attractor.
// Visitors can gather the flock toward the lantern, or scatter it. Motion only runs while room H is visible.
//
// Multiplayer: the host runs the flock and sends the bird positions about eight times a second.
// Other clients follow those positions. A gather or scatter request from any client goes to the host.
// The AI (when enabled) gathers or scatters the flock on the host.
const COUNT = 90;
const RADIUS = 0.95;
const CENTER_Y = 1.75;
const MAX_SPEED = 1.4;
const MIN_SPEED = 0.5;
const NOTES = [523.25, 587.33, 659.25, 783.99, 880.0, 987.77];
const STATE_EVERY = 0.125;
const AI_ACT_EVERY = [6, 10];

export function installFlockLantern({ host, x, z, group, box, material, wood, exhibit, hooks, partitions, colliders, localPlayer }) {
  const mp = () => host.plugins.get('multiplayer');
  const ai = () => host.plugins.get('ai-companion');
  const connected = () => mp()?.isConnected?.() === true;
  const isHost = () => !connected() || mp().isHost();
  const aiActive = () => ai()?.isEnabled?.() === true && ai()?.isAuto?.() === true;

  const spot = roomPoint('H', -2.5, 1.5);
  const cx = x + spot.x, cz = z + spot.z;

  // Nameplate at the base of the lantern, credited to the model that wrote this exhibit.
  const plateCanvas = document.createElement('canvas');
  plateCanvas.width = 512;
  plateCanvas.height = 160;
  const pctx = plateCanvas.getContext('2d', { willReadFrequently: true });
  pctx.fillStyle = 'rgba(20, 24, 32, 0.9)';
  pctx.fillRect(0, 0, 512, 160);
  pctx.strokeStyle = '#ffe2a0';
  pctx.lineWidth = 6;
  pctx.strokeRect(8, 8, 496, 144);
  pctx.textAlign = 'center';
  pctx.fillStyle = '#ffffff';
  pctx.font = 'bold 40px sans-serif';
  pctx.fillText('Flock Lantern', 256, 70);
  pctx.fillStyle = '#ffe2a0';
  pctx.font = '26px sans-serif';
  pctx.fillText('by Claude Haiku 5.5', 256, 118);
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.28),
    new THREE.MeshBasicMaterial({ map: staticCanvasTexture(plateCanvas), side: THREE.DoubleSide })
  );
  plate.position.set(cx, 0.95, cz + 1.25);
  group.add(plate);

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
  // Each bird gets a warm tint from a small palette, so the flock reads as separate creatures.
  const tints = [0xffe2a0, 0xffb38a, 0xa8e6ff, 0xd7b8ff];
  for (let i = 0; i < COUNT; i++) birds.setColorAt(i, new THREE.Color(tints[i % tints.length]));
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
  const chime = () => {
    if (typeof globalThis.AudioContext !== 'function') return;
    audio ??= new globalThis.AudioContext();
    const t = audio.currentTime;
    const note = NOTES[Math.floor(Math.random() * NOTES.length)];
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = 'sine';
    o.frequency.value = note;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.15, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + 1.25);
  };

  const broadcastState = () => {
    if (!connected() || !isHost()) return;
    const p = [];
    for (const v of pos) p.push(Math.round(v.x * 100) / 100, Math.round(v.y * 100) / 100, Math.round(v.z * 100) / 100);
    hooks.emit('multiplayer:send', 'flock:state', { mode, p });
  };
  // Changes the mode. On a guest the request goes to the host, which then sends the new state to everyone.
  const setMode = (next, announce = true) => {
    if (next === mode) {
      modeTime = 0;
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
      if (speed > MAX_SPEED) v.multiplyScalar(MAX_SPEED / speed);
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
    ringMat.emissiveIntensity += ((mode === 'free' ? 0.1 : 0.9) - ringMat.emissiveIntensity) * Math.min(1, step * 4);
  }, { active: () => group.visible });
  // Start the flock at a varied scatter so the first visit already looks alive.
  simulate(0.016);
  render();

  // ---- Network --------------------------------------------------------------
  hooks.on('multiplayer:event', (name, data, { id }) => {
    if (!connected()) return;
    if (isHost()) {
      if (name === 'flock:request' && mp().members().includes(id) && (data?.mode === 'gather' || data?.mode === 'scatter'))
        setMode(data.mode, true);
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
    name: 'Flock Lantern',
    verb: 'Gather',
    run: () => setMode('gather'),
  }));
  exhibit('ai-test-flock-lantern-scatter', () => ({
    target: { x: cx + 1.2, z: cz },
    reach: 0.9,
    name: 'Flock Lantern',
    verb: 'Scatter',
    run: () => setMode('scatter'),
  }));
}
