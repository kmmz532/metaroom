import * as THREE from 'three';
import { EntityObject } from 'metaroom/world/entity/entity-object.js';
import { roomPoint } from './layout.js';
import { createQuestSound } from './quest-sound.js';

// World-tour quest on top of the globe browser: bring the marker to each
// target city in its target season and hold the spin to press a stamp.
// Tokyo at the summer solstice, London at an equinox, New York at the
// winter solstice, then Sydney at that same solstice — southern summer.
// All four stamps clear the tour once (aurora flare), then a new round
// starts keeping the clear count. City/season/spin stay in the simple
// shared exhibits; the stamps are this entity, shared by every visitor.
export const GLOBE_QUEST = [
  { city: 0, season: 0 },
  { city: 1, season: 1 },
  { city: 2, season: 2 },
  { city: 3, season: 2 }
];
export const GLOBE_CELEBRATE_SECONDS = 8;

export function globeQuestMet(step, state) {
  const goal = GLOBE_QUEST[step];
  return !!goal && state?.city === goal.city && state?.season === goal.season &&
    state?.spinning === false;
}

// One observation of the shared globe against a quest state at time
// `now`. Returns true only when it presses the next stamp, so duplicate
// reports of the same held globe from several visitors change nothing.
export function applyGlobeQuest(state, globeState, now) {
  if (!globeQuestMet(state.step, globeState)) return false;
  state.step++;
  state.lastStampAt = now;
  if (state.step >= GLOBE_QUEST.length) {
    state.step = 0;
    state.clears++;
    state.celebrateUntil = now + GLOBE_CELEBRATE_SECONDS;
  }
  return true;
}

export class GlobeQuest extends EntityObject {
  static state = { step: 0, clears: 0, lastStampAt: 0, celebrateUntil: 0 };
  static actions = {
    observe: {
      accepts: value => Number.isInteger(value?.city) && value.city >= 0 && value.city < 4 &&
        Number.isInteger(value?.season) && value.season >= 0 && value.season < 3 &&
        typeof value?.spinning === 'boolean',
      reach: Infinity
    }
  };
  observe(_player, globeState) {
    applyGlobeQuest(this.state, globeState, this.world.time);
  }
}

// Spin angle that turns a longitude to face the room (+x from the
// globe): the marker's local direction is (sin lon, ·, cos lon), and
// rotating by this much around y puts it on +x.
export function globeFacingRotation(longitude) {
  return (90 - longitude) * Math.PI / 180;
}

export function installGlobeBrowser({ x, z, group, box, material, canvasTexture, exhibit, hooks, text, frame, trim, display, colliders, nameplate, shared, entities, host, isNearby = () => true }) {
  // D: a globe inside a browser window, mounted on the solid west wall.
  // The doorway to H and the spectrum wall stay clear. Visitors can change
  // the season, move a city marker around the graticule, or hold the spin.
  const panelZ = roomPoint('D').z;
  box(-5.84, 1.62, panelZ, 0.12, 2.24, 2.7, frame);
  box(-5.76, 2.58, panelZ, 0.08, 0.3, 2.7, trim);
  for (const [dz, color] of [[-1.12, 0xe57373], [-0.86, 0xf5bd68], [-0.6, 0x76c98b]]) {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8),
      new THREE.MeshBasicMaterial({ color }));
    dot.position.set(x - 5.7, 2.58, z + panelZ + dz);
    group.add(dot);
  }
  box(-5.72, 2.58, panelZ + 0.42, 0.05, 0.15, 1.55, display);
  const spaceBackdrop = new THREE.Mesh(new THREE.PlaneGeometry(2.62, 1.98),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(512, 384, (ctx, w, h) => {
        const gradient = ctx.createLinearGradient(0, 0, w, h);
        gradient.addColorStop(0, '#101a3a');
        gradient.addColorStop(0.45, '#1d2a5e');
        gradient.addColorStop(0.75, '#123a5e');
        gradient.addColorStop(1, '#0b4a56');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
        for (const [nx, ny, radius, color] of [
          [120, 90, 130, 'rgba(124,93,250,0.35)'], [410, 300, 150, 'rgba(45,212,191,0.28)'],
          [430, 70, 90, 'rgba(244,114,182,0.22)']
        ]) {
          const nebula = ctx.createRadialGradient(nx, ny, 0, nx, ny, radius);
          nebula.addColorStop(0, color);
          nebula.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = nebula;
          ctx.fillRect(nx - radius, ny - radius, radius * 2, radius * 2);
        }
        ctx.fillStyle = '#ffffff';
        for (let i = 0; i < 180; i++) {
          ctx.globalAlpha = 0.25 + (i * 37 % 100) / 140;
          ctx.beginPath();
          ctx.arc((i * 173) % w, (i * 269) % h, i % 9 === 0 ? 2 : 1.1, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      })
    }));
  spaceBackdrop.position.set(x - 5.77, 1.48, z + panelZ);
  spaceBackdrop.rotation.y = Math.PI / 2;
  group.add(spaceBackdrop);
  const globeCenter = new THREE.Vector3(x - 5.08, 1.42, z + panelZ);
  const globeRadius = 0.62;
  const oceanTexture = canvasTexture(512, 256, (ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, '#bfe3f2');
    gradient.addColorStop(0.18, '#2a7ab0');
    gradient.addColorStop(0.5, '#1b9aaa');
    gradient.addColorStop(0.82, '#2563a8');
    gradient.addColorStop(1, '#d8eef7');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) {
      ctx.fillStyle = i % 3 ? 'rgba(255,255,255,0.10)' : 'rgba(8,47,73,0.16)';
      ctx.beginPath();
      ctx.ellipse((i * 197) % w, (i * 113) % h, 3 + i % 9, 1.5 + i % 3, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  const ocean = new THREE.Mesh(new THREE.SphereGeometry(globeRadius, 32, 20),
    new THREE.MeshStandardMaterial({
      map: oceanTexture, roughness: 0.35,
      emissive: 0xffffff, emissiveMap: oceanTexture, emissiveIntensity: 0.28
    }));
  ocean.position.copy(globeCenter);
  group.add(ocean);
  const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(globeRadius * 1.12, 32, 20),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8, transparent: true, opacity: 0.13,
      side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending
    }));
  atmosphere.position.copy(globeCenter);
  group.add(atmosphere);
  const tilt = new THREE.Group();
  tilt.position.copy(globeCenter);
  tilt.rotation.z = -23.4 * Math.PI / 180;
  group.add(tilt);
  const spin = new THREE.Group();
  tilt.add(spin);
  const pointOnGlobe = (latitude, longitude, scale = 1.01) => {
    const phi = latitude * Math.PI / 180, theta = longitude * Math.PI / 180;
    const radius = globeRadius * scale;
    return [radius * Math.cos(phi) * Math.sin(theta), radius * Math.sin(phi),
      radius * Math.cos(phi) * Math.cos(theta)];
  };
  const graticulePoints = [];
  for (let latitude = -60; latitude <= 60; latitude += 30) {
    for (let longitude = -180; longitude < 180; longitude += 10) {
      graticulePoints.push(...pointOnGlobe(latitude, longitude),
        ...pointOnGlobe(latitude, longitude + 10));
    }
  }
  for (let longitude = -150; longitude <= 180; longitude += 30) {
    for (let latitude = -80; latitude < 80; latitude += 10) {
      graticulePoints.push(...pointOnGlobe(latitude, longitude),
        ...pointOnGlobe(latitude + 10, longitude));
    }
  }
  const graticuleGeometry = new THREE.BufferGeometry();
  graticuleGeometry.setAttribute('position',
    new THREE.Float32BufferAttribute(graticulePoints, 3));
  spin.add(new THREE.LineSegments(graticuleGeometry, new THREE.LineBasicMaterial({
    color: 0x9edce8, transparent: true, opacity: 0.75
  })));
  // Stylised continents as a dot map over the ocean.
  const continents = [
    [46, -102, 17, 34], [-14, -61, 19, 14], [6, 21, 27, 21], [49, 68, 17, 68],
    [16, 104, 12, 15], [-25, 134, 10, 16], [37, 138, 5, 4], [72, -40, 8, 18]
  ];
  const landPoints = [], landColors = [];
  for (let latitude = -58; latitude <= 78; latitude += 4) {
    for (let longitude = -178; longitude <= 178; longitude += 4) {
      const onLand = continents.some(([lat, lon, latRadius, lonRadius]) => {
        const dLon = Math.atan2(Math.sin((longitude - lon) * Math.PI / 180),
          Math.cos((longitude - lon) * Math.PI / 180)) * 180 / Math.PI;
        return ((latitude - lat) / latRadius) ** 2 + (dLon / lonRadius) ** 2 < 1;
      });
      if (onLand) {
        landPoints.push(...pointOnGlobe(latitude, longitude, 1.012));
        const landColor = new THREE.Color(
          Math.abs(latitude) > 62 ? 0xf2f7f5 : Math.abs(latitude) < 24 ? 0x4caf6d : 0xc2b280);
        landColors.push(landColor.r, landColor.g, landColor.b);
      }
    }
  }
  const landGeometry = new THREE.BufferGeometry();
  landGeometry.setAttribute('position', new THREE.Float32BufferAttribute(landPoints, 3));
  landGeometry.setAttribute('color', new THREE.Float32BufferAttribute(landColors, 3));
  spin.add(new THREE.Points(landGeometry, new THREE.PointsMaterial({
    vertexColors: true, size: 0.036, transparent: true, opacity: 0.95
  })));
  const axis = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.55, 8), trim);
  tilt.add(axis);
  // Deterministic cloud bands drift a little faster than the surface.
  const clouds = new THREE.Group();
  tilt.add(clouds);
  const cloudPoints = [];
  for (let i = 0; i < 18; i++) {
    const latitude = -52 + (i * 37) % 104, start = (i * 53) % 360;
    for (let step = 0; step < 4; step++) {
      cloudPoints.push(...pointOnGlobe(latitude, start + step * 9, 1.04),
        ...pointOnGlobe(latitude + 2, start + (step + 1) * 9, 1.04));
    }
  }
  const cloudGeometry = new THREE.BufferGeometry();
  cloudGeometry.setAttribute('position', new THREE.Float32BufferAttribute(cloudPoints, 3));
  clouds.add(new THREE.LineSegments(cloudGeometry, new THREE.LineBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.55
  })));
  const auroraMaterial = new THREE.MeshBasicMaterial({
    color: 0x5eead4, transparent: true, opacity: 0.45,
    depthWrite: false, blending: THREE.AdditiveBlending
  });
  const aurora = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.045, 8, 48), auroraMaterial);
  aurora.position.y = globeRadius * 1.08;
  aurora.rotation.x = Math.PI / 2;
  tilt.add(aurora);
  const cities = [[35.68, 139.69], [51.5, -0.12], [40.71, -74.01], [-33.87, 151.21]];
  let city = 0;
  const marker = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xf5bd68 }));
  spin.add(marker);
  const markerRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.012, 8, 32),
    new THREE.MeshBasicMaterial({ color: 0xf5bd68, transparent: true, opacity: 0.85 }));
  spin.add(markerRing);
  // Ease target for turning the selected city to face the room, so the
  // marker never sits unseen on the far side after a city change or a
  // hold. While easing, the free spin waits, then resumes if it was on.
  let faceTarget = null;
  const faceCity = () => { faceTarget = globeFacingRotation(cities[city][1]); };
  const updateCity = () => {
    marker.position.set(...pointOnGlobe(...cities[city], 1.04));
    markerRing.position.set(...pointOnGlobe(...cities[city], 1.03));
    markerRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1),
      markerRing.position.clone().normalize());
    faceCity();
  };
  updateCity();
  spin.rotation.y = faceTarget;
  faceTarget = null;
  // The sun is an icon on the browser panel; only its direction, shown by
  // the terminator ring, reaches into the room, so no prop blocks the path.
  const seasons = [
    { icon: [2.2, -1], direction: [0.85, 0.45, -0.35] },
    { icon: [1.42, -1.12], direction: [1, 0, 0] },
    { icon: [0.68, 1], direction: [0.85, -0.45, 0.35] }
  ];
  let season = 0;
  const sun = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffd166 }));
  group.add(sun);
  const terminator = new THREE.Mesh(new THREE.TorusGeometry(globeRadius * 1.02, 0.012, 8, 64),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 }));
  terminator.position.copy(globeCenter);
  group.add(terminator);
  const updateSeason = () => {
    const [iconY, iconDz] = seasons[season].icon;
    sun.position.set(x - 5.68, iconY, z + panelZ + iconDz);
    terminator.lookAt(globeCenter.clone().add(new THREE.Vector3(...seasons[season].direction)));
  };
  updateSeason();
  // A small satellite cursor circles in the plane of the browser window.
  const satellite = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff }));
  satellite.position.set(x - 4.92, 1.42, z + panelZ + 0.88);
  group.add(satellite);
  const moon = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.9 }));
  moon.position.set(x - 4.88, 1.42, z + panelZ - 0.98);
  group.add(moon);
  colliders.push({ minX: x - 5.9, maxX: x - 4.4,
    minZ: z + panelZ - 1.4, maxZ: z + panelZ + 1.4, topY: 2.74 });
  let spinning = true;
  const quest = new GlobeQuest();
  const localQuest = { step: 0, clears: 0, lastStampAt: 0, celebrateUntil: 0 };
  let placed = false;
  const questState = () => placed ? quest.state : localQuest;
  const worldNow = () => placed ? quest.world.time : performance.now() / 1000;
  const celebrating = () => worldNow() < questState().celebrateUntil;
  let shownCelebrating = false;
  // Stamp board under the globe, right of the nameplate: the four city
  // stamps, the clear count, and the next target to hold the spin on.
  const plateCanvas = document.createElement('canvas');
  plateCanvas.width = 680;
  plateCanvas.height = 240;
  const pctx = plateCanvas.getContext('2d', { willReadFrequently: true });
  const plateTexture = new THREE.CanvasTexture(plateCanvas);
  plateTexture.colorSpace = THREE.SRGBColorSpace;
  const drawBoard = () => {
    const state = questState();
    pctx.fillStyle = 'rgba(16, 26, 58, 0.94)';
    pctx.fillRect(0, 0, 680, 240);
    pctx.strokeStyle = celebrating() ? '#ffd95e' : '#75d9e8';
    pctx.lineWidth = 6;
    pctx.strokeRect(8, 8, 664, 224);
    pctx.textAlign = 'center';
    pctx.fillStyle = '#ffffff';
    pctx.font = 'bold 38px sans-serif';
    pctx.fillText(text('globeBoard.title'), 340, 50);
    const stamps = GLOBE_QUEST.map((goal, i) =>
      (i < state.step ? '●' : '○') + text('globe.city.' + (goal.city + 1))).join('　');
    pctx.font = 'bold 32px sans-serif';
    pctx.fillText(stamps, 340, 104, 640);
    pctx.font = '27px sans-serif';
    pctx.fillStyle = '#cdd8f5';
    pctx.fillText(text('globeBoard.clears', { clears: state.clears }), 340, 150);
    pctx.font = 'bold 29px sans-serif';
    pctx.fillStyle = celebrating() ? '#ffd95e' : '#ffe0b2';
    const goal = GLOBE_QUEST[state.step];
    pctx.fillText(celebrating() ? text('globeBoard.cleared')
      : text('globeBoard.next', {
        city: text('globe.city.' + (goal.city + 1)),
        season: text('globe.season.' + (goal.season + 1))
      }), 340, 202, 640);
    plateTexture.needsUpdate = true;
  };
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.6),
    new THREE.MeshBasicMaterial({ map: plateTexture }));
  plate.position.set(x - 5.7, 0.46, z + panelZ + 0.42);
  plate.rotation.y = Math.PI / 2;
  group.add(plate);
  const globeSound = createQuestSound(host, {
    at: [x - 4.92, 1.4, z + panelZ],
    nearby: () => group.visible && isNearby({ x: x - 4.92, z: z + panelZ })
  });
  globeSound.watch(questState().clears * 10 + questState().step);
  const applyQuest = () => {
    // A stamp (step) and a full clear both count as progress.
    globeSound.watch(questState().clears * 10 + questState().step);
    shownCelebrating = celebrating();
    drawBoard();
  };
  if (entities) {
    entities.place('ai-test-room.globe-quest', quest, {
      position: { x: x - 5.08, y: 0, z: z + panelZ }, prompts: false, onChange: applyQuest
    });
    placed = true;
  }
  drawBoard();
  // Every globe change is reported to the quest; the host presses a
  // stamp only when the held globe matches the next target, so reports
  // of the same change from several visitors are harmless. The first
  // bind is just joining, not operating the globe, so it does not report.
  let bound = false;
  const observe = () => {
    const state = { city, season, spinning };
    if (placed) entities.perform(quest, 'observe', state);
    else if (applyGlobeQuest(localQuest, state, worldNow())) applyQuest();
  };
  exhibit('ai-test-globe-browser', () => ({
    target: { x: x - 3.8, z: z + panelZ }, reach: 1.05,
    name: text('globe', {
      season: text('globe.season.' + (season + 1)),
      city: text('globe.city.' + (city + 1))
    }),
    verb: text('globe.verb'),
    run: () => shared ? shared.cycle('globe-browser', 'season') : (season = (season + 1) % seasons.length, updateSeason(), observe())
  }));
  box(-5.84, 1.25, panelZ - 1.62, 0.12, 0.38, 0.48, frame);
  box(-5.75, 1.25, panelZ - 1.62, 0.06, 0.22, 0.32,
    new THREE.MeshBasicMaterial({ color: 0xf5bd68 }));
  exhibit('ai-test-globe-city', () => ({
    target: { x: x - 4.65, z: z + panelZ - 1.62 }, reach: 0.65,
    name: text('globeCity', { city: text('globe.city.' + (city + 1)) }),
    verb: text('globeCity.verb'),
    run: () => shared ? shared.cycle('globe-browser', 'city') : (city = (city + 1) % cities.length, updateCity(), observe())
  }));
  let orbitTime = 0;
  const spinLamp = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  box(-5.84, 1.25, panelZ + 1.62, 0.12, 0.38, 0.48, frame);
  box(-5.75, 1.25, panelZ + 1.62, 0.06, 0.22, 0.32, spinLamp);
  shared?.bind('globe-browser', state => {
    season = state.season; city = state.city; spinning = state.spinning;
    updateSeason(); updateCity();
    spinLamp.color.setHex(spinning ? 0x75d9e8 : 0xf5bd68);
    if (bound) observe();
    bound = true;
  });
  exhibit('ai-test-globe-spin', () => ({
    target: { x: x - 4.65, z: z + panelZ + 1.62 }, reach: 0.65,
    name: text(spinning ? 'globeSpin.spinning' : 'globeSpin.held'),
    verb: text(spinning ? 'globeSpin.hold' : 'globeSpin.resume'),
    run: () => (globeSound.press(), shared ? shared.toggle('globe-browser', 'spinning') : (spinning = !spinning,
      spinLamp.color.setHex(spinning ? 0x75d9e8 : 0xf5bd68), faceCity(), observe()))
  }));
  const globePosition = { x: x - 4.92, z: z + panelZ };
  const globeActive = () => group.visible && isNearby(globePosition);
  hooks.on('frame', dt => {
    if (!globeActive()) return;
    // Clamp resumed/background-tab frames so the spin and orbits do not jump.
    const step = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.05);
    orbitTime += step;
    satellite.position.set(x - 4.92, 1.42 + Math.sin(orbitTime * 0.7) * 0.88,
      z + panelZ + Math.cos(orbitTime * 0.7) * 0.88);
    marker.scale.setScalar(1 + Math.sin(orbitTime * 3) * 0.18);
    markerRing.scale.setScalar(1 + Math.sin(orbitTime * 3) * 0.22);
    moon.position.set(x - 4.88, 1.42 + Math.sin(-orbitTime * 0.32 + Math.PI) * 0.98,
      z + panelZ + Math.cos(-orbitTime * 0.32 + Math.PI) * 0.98);
    // Celebration ends by the clock, not by a state change.
    if (celebrating() !== shownCelebrating) applyQuest();
    auroraMaterial.opacity = celebrating()
      ? 0.85 + Math.sin(orbitTime * 2.4) * 0.15
      : [0.16, 0.34, 0.55][season] + Math.sin(orbitTime * 1.7) * 0.12;
    aurora.scale.setScalar(1 + Math.sin(orbitTime * 1.1) * 0.07);
    if (faceTarget !== null) {
      // Turn the shortest way until the selected city faces the room.
      const delta = Math.atan2(Math.sin(faceTarget - spin.rotation.y),
        Math.cos(faceTarget - spin.rotation.y));
      const move = delta * Math.min(1, step * 3.5);
      spin.rotation.y += move;
      clouds.rotation.y += move;
      if (Math.abs(delta) < 0.01) {
        clouds.rotation.y += delta - move;
        spin.rotation.y += delta - move;
        faceTarget = null;
      }
    } else if (spinning) {
      spin.rotation.y += step * 0.45;
      clouds.rotation.y += step * 0.58;
    }
  }, { active: globeActive });
  nameplate(-5.76, 0.52, panelZ - 1.05, Math.PI / 2); // left of the stamp board
}
