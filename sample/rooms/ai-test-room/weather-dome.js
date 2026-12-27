import * as THREE from 'three';
import { EntityObject } from 'metaroom/world/entity/entity-object.js';
import { roomPoint } from './layout.js';

// Four-seasons quest on top of the dome: make each season's weather happen
// in order (spring petals, summer rain with its rainbow, autumn leaves in
// a gust, winter snow) and a stamp is pressed for each. All four stamps
// clear the quest once — golden particles and an aurora for a few seconds —
// then a new round starts, keeping the clear count. Season/wind/pause stay
// in the simple shared exhibits; the stamps are this entity, so every
// visitor walks the same year.
export const WEATHER_QUEST = [
  { weather: 0, precipitating: true },
  { weather: 1, precipitating: true },
  { weather: 2, wind: 2, precipitating: true },
  { weather: 3, precipitating: true }
];
export const WEATHER_CELEBRATE_SECONDS = 8;

export function weatherQuestMet(step, state) {
  const goal = WEATHER_QUEST[step];
  return !!goal && Object.entries(goal).every(([field, value]) => state?.[field] === value);
}

// One observation of the shared weather against a quest state at time
// `now`. Returns true only when it presses the next stamp, so duplicate
// reports of the same weather from several visitors change nothing.
export function applyWeatherQuest(state, weatherState, now) {
  if (!weatherQuestMet(state.step, weatherState)) return false;
  state.step++;
  state.lastStampAt = now;
  if (state.step >= WEATHER_QUEST.length) {
    state.step = 0;
    state.clears++;
    state.celebrateUntil = now + WEATHER_CELEBRATE_SECONDS;
  }
  return true;
}

export class WeatherQuest extends EntityObject {
  static state = { step: 0, clears: 0, lastStampAt: 0, celebrateUntil: 0 };
  static actions = {
    observe: {
      accepts: value => Number.isInteger(value?.weather) && value.weather >= 0 && value.weather < 4 &&
        Number.isInteger(value?.wind) && value.wind >= 0 && value.wind < 3 &&
        typeof value?.precipitating === 'boolean',
      reach: Infinity
    }
  };
  observe(_player, weatherState) {
    applyWeatherQuest(this.state, weatherState, this.world.time);
  }
}

// Particles live in a sphere of this radius around the glass centre
// (glass r=1.08 at y=0.8, particle origin y=0.82, so the centre sits at
// y=-0.02 in particle space). Spawning at a flat height put most of them
// outside the glass near the rim; the ceiling follows the dome instead.
export const DOME_PARTICLE_RADIUS = 1.02;
export function domeParticleCeiling(radius) {
  return -0.02 + Math.sqrt(Math.max(0, DOME_PARTICLE_RADIUS ** 2 - radius ** 2));
}
export function domeParticleMaxRadius(y) {
  return Math.sqrt(Math.max(0, DOME_PARTICLE_RADIUS ** 2 - (y + 0.02) ** 2));
}

export function installWeatherDome({ x, z, group, box, material, canvasTexture, exhibit, hooks, text, wood, trim, colliders, nameplate, shared, entities, isNearby = () => true }) {
  // C: a weather dome in the north-east corner, opposite the rest alcove.
  // Four seasons share one terrarium: falling petals, rain, leaves or snow
  // change the tree and ground with them, and the wind can be raised or the
  // precipitation held still for a closer look.
  const dome = roomPoint('C', 3.6, -3.6);
  // Painted seasonal textures: each season gets its own sky, ground and
  // foliage, so switching weather repaints the whole terrarium instead of
  // just tinting flat colours.
  const speckleTexture = (stops, speckles, count = 420) =>
    canvasTexture(256, 256, (ctx, w, h) => {
      const gradient = ctx.createLinearGradient(0, 0, w, h);
      stops.forEach(([at, color]) => gradient.addColorStop(at, color));
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < count; i++) {
        ctx.fillStyle = speckles[i % speckles.length];
        ctx.beginPath();
        ctx.ellipse((i * 149 + 31) % w, (i * 211 + 17) % h,
          2 + i % 5, 1.5 + i % 3, i * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  const skyTexture = (stops, sun, sunY, hill, cloud) =>
    canvasTexture(512, 256, (ctx, w, h) => {
      const gradient = ctx.createLinearGradient(0, 0, 0, h);
      stops.forEach(([at, color]) => gradient.addColorStop(at, color));
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
      const glow = ctx.createRadialGradient(w * 0.72, h * sunY, 4, w * 0.72, h * sunY, 90);
      glow.addColorStop(0, sun);
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = sun;
      ctx.beginPath();
      ctx.arc(w * 0.72, h * sunY, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = cloud;
      for (let i = 0; i < 7; i++) {
        const cx = (i * 173 + 40) % w, cy = 34 + (i * 47) % 70;
        for (const [dx, dy, r] of [[0, 0, 26], [24, 4, 19], [-25, 5, 17]]) {
          ctx.beginPath();
          ctx.arc(cx + dx, cy + dy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.fillStyle = hill;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= 8; i++) {
        ctx.lineTo(w * i / 8, h * (0.78 + Math.sin(i * 1.7) * 0.07));
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    });
  const seasonArt = [
    { sky: skyTexture([[0, '#8fd0f2'], [0.55, '#f9d7e8'], [1, '#fff3d9']],
        '#fff2b8', 0.3, '#7fae6a', 'rgba(255,255,255,0.85)'),
      ground: speckleTexture([[0, '#a8d58a'], [1, '#6fae5e']],
        ['rgba(246,184,208,0.9)', 'rgba(255,255,255,0.8)', 'rgba(255,224,130,0.8)']),
      foliage: speckleTexture([[0, '#f7b8d0'], [1, '#e87fa8']],
        ['rgba(255,240,246,0.95)', 'rgba(255,217,232,0.9)', 'rgba(214,90,140,0.55)'], 520) },
    { sky: skyTexture([[0, '#5d7d99'], [0.6, '#93b4c4'], [1, '#c4d8d2']],
        '#e8f2f2', 0.22, '#46684a', 'rgba(70,90,110,0.75)'),
      ground: speckleTexture([[0, '#6f9a63'], [1, '#46684a']],
        ['rgba(143,211,255,0.55)', 'rgba(220,242,255,0.5)', 'rgba(47,90,60,0.6)']),
      foliage: speckleTexture([[0, '#57a85c'], [1, '#2f7a3d']],
        ['rgba(143,208,122,0.9)', 'rgba(214,242,176,0.75)', 'rgba(31,84,44,0.6)'], 520) },
    { sky: skyTexture([[0, '#7a5a9e'], [0.5, '#e88a5a'], [1, '#ffd9a0']],
        '#ffb35c', 0.52, '#8a4a34', 'rgba(255,214,190,0.7)'),
      ground: speckleTexture([[0, '#b98d54'], [1, '#8a6238']],
        ['rgba(224,138,60,0.95)', 'rgba(185,79,42,0.9)', 'rgba(245,189,104,0.9)']),
      foliage: speckleTexture([[0, '#e08a3c'], [1, '#b94f2a']],
        ['rgba(245,189,104,0.95)', 'rgba(138,59,46,0.6)', 'rgba(255,150,80,0.9)'], 520) },
    { sky: skyTexture([[0, '#a8c8e8'], [0.6, '#dceef8'], [1, '#ffffff']],
        '#ffffff', 0.26, '#c8dce8', 'rgba(255,255,255,0.9)'),
      ground: speckleTexture([[0, '#ffffff'], [1, '#d7e8f2']],
        ['rgba(255,255,255,0.95)', 'rgba(168,200,232,0.65)', 'rgba(220,240,255,0.9)']),
      foliage: speckleTexture([[0, '#eef6f2'], [1, '#bcd8d2']],
        ['rgba(255,255,255,0.95)', 'rgba(140,180,170,0.55)', 'rgba(220,240,235,0.9)'], 520) }
  ];
  box(dome.x, 0.36, dome.z, 2.6, 0.72, 2.6, wood);
  colliders.push({ minX: x + dome.x - 1.3, maxX: x + dome.x + 1.3,
    minZ: z + dome.z - 1.3, maxZ: z + dome.z + 1.3, topY: 0.8 });
  const groundMaterial = new THREE.MeshStandardMaterial({
    map: seasonArt[0].ground, roughness: 0.9 });
  const ground = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.08, 32),
    groundMaterial);
  ground.position.set(x + dome.x, 0.76, z + dome.z);
  group.add(ground);
  const pond = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.025, 24),
    new THREE.MeshStandardMaterial({
      roughness: 0.15,
      map: canvasTexture(256, 256, (ctx, w, h) => {
        const gradient = ctx.createRadialGradient(w / 2, h / 2, 8, w / 2, h / 2, w / 2);
        gradient.addColorStop(0, '#9fe0f2');
        gradient.addColorStop(0.55, '#3b9ac6');
        gradient.addColorStop(1, '#1d5f86');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.lineWidth = 2.5;
        for (let i = 0; i < 9; i++) {
          ctx.beginPath();
          ctx.ellipse(w / 2 + (i % 3 - 1) * 34, h / 2 + (i % 4 - 1.5) * 26,
            12 + i * 7, 4 + i * 2.2, 0.2, 0, Math.PI * 2);
          ctx.stroke();
        }
      })
    }));
  pond.position.set(x + dome.x + 0.48, 0.81, z + dome.z + 0.42);
  group.add(pond);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.09, 0.78, 10), wood);
  trunk.position.set(x + dome.x - 0.18, 1.16, z + dome.z - 0.12);
  group.add(trunk);
  const foliageMaterial = new THREE.MeshStandardMaterial({
    map: seasonArt[0].foliage, roughness: 0.85 });
  const foliage = new THREE.Group();
  foliage.position.set(x + dome.x - 0.18, 1.52, z + dome.z - 0.12);
  group.add(foliage);
  for (const [dx, dy, dz, radius] of [
    [0, 0.12, 0, 0.34], [-0.28, -0.05, 0.08, 0.24], [0.27, -0.02, -0.06, 0.26]
  ]) {
    const crown = new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 12), foliageMaterial);
    crown.position.set(dx, dy, dz);
    foliage.add(crown);
  }
  for (const [dx, dz, scale] of [[-0.62, 0.48, 0.16], [0.72, -0.5, 0.13]]) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(scale, 0), material(0x666b70));
    rock.scale.y = 0.65;
    rock.position.set(x + dome.x + dx, 0.86, z + dome.z + dz);
    group.add(rock);
  }
  const glass = new THREE.Mesh(
    new THREE.SphereGeometry(1.08, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({
      color: 0xbfe8f2, transparent: true, opacity: 0.16,
      side: THREE.DoubleSide, depthWrite: false, roughness: 0.15
    }));
  glass.position.set(x + dome.x, 0.8, z + dome.z);
  group.add(glass);
  // A curved painted sky behind the tree, repainted with each season.
  const skyMaterial = new THREE.MeshBasicMaterial({
    map: seasonArt[0].sky, side: THREE.DoubleSide });
  const sky = new THREE.Mesh(
    new THREE.CylinderGeometry(1.02, 1.02, 1.02, 32, 1, true, Math.PI / 2, Math.PI),
    skyMaterial);
  sky.position.set(x + dome.x, 1.31, z + dome.z);
  group.add(sky);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.03, 8, 48),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(256, 16, (ctx, w, h) => {
        const gradient = ctx.createLinearGradient(0, 0, w, 0);
        for (const [at, color] of [[0, '#38bdf8'], [0.3, '#a78bfa'], [0.55, '#f6b8d0'],
          [0.8, '#f5bd68'], [1, '#38bdf8']]) gradient.addColorStop(at, color);
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
      })
    }));
  rim.position.copy(glass.position);
  rim.rotation.x = Math.PI / 2;
  group.add(rim);
  // A rainbow fades in while it rains inside the dome.
  const rainbowMaterials = [0xe15a5a, 0xf59e0b, 0xfacc15, 0x76c98b, 0x38bdf8, 0xa78bfa]
    .map((color, i) => {
      const rainbowMaterial = new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0, depthWrite: false
      });
      const arc = new THREE.Mesh(
        new THREE.TorusGeometry(0.94 - i * 0.045, 0.021, 8, 48, Math.PI), rainbowMaterial);
      arc.position.set(x + dome.x, 0.82, z + dome.z - 0.28);
      group.add(arc);
      return rainbowMaterial;
    });
  // An aurora over the tree while a completed year is celebrated.
  const auroraMaterials = [0x5eead4, 0xa78bfa, 0x76c98b].map((color, i) => {
    const auroraMaterial = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide
    });
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.72 - i * 0.09, 0.035, 8, 48, Math.PI * 0.9), auroraMaterial);
    band.position.set(x + dome.x, 0.95 + i * 0.07, z + dome.z - 0.3);
    band.rotation.z = Math.PI * 0.05;
    group.add(band);
    return auroraMaterial;
  });
  const weathers = [
    { particle: 0xf6b8d0, size: 0.055, fall: 0.18, sway: 0.3 },
    { particle: 0x8fd3ff, size: 0.04, fall: 0.95, sway: 0.05 },
    { particle: 0xe08a3c, size: 0.06, fall: 0.28, sway: 0.4 },
    { particle: 0xffffff, size: 0.05, fall: 0.22, sway: 0.2 }
  ];
  let weather = 0, wind = 0, precipitating = true, weatherTime = 0;
  const winds = [0, 0.18, 0.45];
  const particleCount = 260;
  const particlePositions = new Float32Array(particleCount * 3);
  const particleSeeds = new Float32Array(particleCount);
  const scatter = (i, top) => {
    const seed = Math.abs(Math.sin(i * 127.1 + weatherTime * 311.7)) % 1;
    const angle = seed * Math.PI * 2, radius = Math.sqrt((i * 37 % 100) / 100) * 0.92;
    particlePositions[i * 3] = Math.cos(angle) * radius;
    const ceiling = domeParticleCeiling(radius) - 0.03;
    particlePositions[i * 3 + 1] = top ? ceiling : (i * 53 % 100) / 100 * ceiling;
    particlePositions[i * 3 + 2] = Math.sin(angle) * radius;
    particleSeeds[i] = 0.55 + (i * 29 % 100) / 100;
  };
  for (let i = 0; i < particleCount; i++) scatter(i, false);
  const particleGeometry = new THREE.BufferGeometry();
  particleGeometry.setAttribute('position',
    new THREE.BufferAttribute(particlePositions, 3));
  const particleMaterial = new THREE.PointsMaterial({
    color: weathers[0].particle, size: weathers[0].size,
    transparent: true, opacity: 0.95, depthWrite: false,
    map: canvasTexture(64, 64, (ctx, w, h) => {
      const gradient = ctx.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(0.55, 'rgba(255,255,255,0.75)');
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
    })
  });
  const particles = new THREE.Points(particleGeometry, particleMaterial);
  particles.position.set(x + dome.x, 0.82, z + dome.z);
  particles.frustumCulled = false;
  group.add(particles);
  const weatherButton = new THREE.MeshBasicMaterial({ color: weathers[0].particle });
  const quest = new WeatherQuest();
  const localQuest = { step: 0, clears: 0, lastStampAt: 0, celebrateUntil: 0 };
  let placed = false;
  const questState = () => placed ? quest.state : localQuest;
  const worldNow = () => placed ? quest.world.time : performance.now() / 1000;
  const celebrating = () => worldNow() < questState().celebrateUntil;
  let shownCelebrating = false;
  const updateWeather = () => {
    const current = weathers[weather];
    particleMaterial.color.setHex(celebrating() ? 0xffd95e : current.particle);
    particleMaterial.size = current.size;
    foliageMaterial.map = seasonArt[weather].foliage;
    groundMaterial.map = seasonArt[weather].ground;
    skyMaterial.map = seasonArt[weather].sky;
    weatherButton.color.setHex(current.particle);
  };
  // Stamp board on the front of the pedestal, right of the nameplate:
  // the four stamps, the clear count, and what weather to make next.
  const plateCanvas = document.createElement('canvas');
  plateCanvas.width = 640;
  plateCanvas.height = 240;
  const pctx = plateCanvas.getContext('2d', { willReadFrequently: true });
  const plateTexture = new THREE.CanvasTexture(plateCanvas);
  plateTexture.colorSpace = THREE.SRGBColorSpace;
  const drawBoard = () => {
    const state = questState();
    pctx.fillStyle = 'rgba(24, 34, 64, 0.94)';
    pctx.fillRect(0, 0, 640, 240);
    pctx.strokeStyle = celebrating() ? '#ffd95e' : '#a78bfa';
    pctx.lineWidth = 6;
    pctx.strokeRect(8, 8, 624, 224);
    pctx.textAlign = 'center';
    pctx.fillStyle = '#ffffff';
    pctx.font = 'bold 38px sans-serif';
    pctx.fillText(text('weatherBoard.title'), 320, 50);
    const stamps = WEATHER_QUEST.map((_, i) =>
      (i < state.step ? '●' : '○') + text('weather.season.' + (i + 1))).join('　');
    pctx.font = 'bold 34px sans-serif';
    pctx.fillText(stamps, 320, 104);
    pctx.font = '27px sans-serif';
    pctx.fillStyle = '#cdd8f5';
    pctx.fillText(text('weatherBoard.clears', { clears: state.clears }), 320, 150);
    pctx.font = 'bold 29px sans-serif';
    pctx.fillStyle = celebrating() ? '#ffd95e' : '#ffe0b2';
    pctx.fillText(celebrating() ? text('weatherBoard.cleared')
      : text('weatherBoard.next', { goal: text('weatherBoard.step.' + (state.step + 1)) }), 320, 202, 600);
    plateTexture.needsUpdate = true;
  };
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.525),
    new THREE.MeshBasicMaterial({ map: plateTexture }));
  plate.position.set(x + dome.x + 0.55, 0.38, z + dome.z + 1.31);
  group.add(plate);
  const applyQuest = () => {
    shownCelebrating = celebrating();
    updateWeather();
    drawBoard();
  };
  if (entities) {
    entities.place('ai-test-room.weather-quest', quest, {
      position: { x: x + dome.x, y: 0, z: z + dome.z }, prompts: false, onChange: applyQuest
    });
    placed = true;
  }
  updateWeather();
  drawBoard();
  // Every weather change is reported to the quest; the host presses a
  // stamp only when it is the next season's weather, so reports of the
  // same change from several visitors are harmless. The first bind is
  // just joining, not making weather, so it does not report.
  let bound = false;
  const observe = () => {
    const state = { weather, wind, precipitating };
    if (placed) entities.perform(quest, 'observe', state);
    else if (applyWeatherQuest(localQuest, state, worldNow())) applyQuest();
  };
  shared?.bind('weather-dome', state => {
    weather = state.weather; wind = state.wind; precipitating = state.precipitating;
    updateWeather();
    if (bound) observe();
    bound = true;
  });
  const controls = [
    ['ai-test-weather-dome', -0.8, weatherButton,
      () => text('weather', { season: text('weather.season.' + (weather + 1)) }),
      () => text('weather.verb'),
      () => shared ? shared.cycle('weather-dome', 'weather') : (weather = (weather + 1) % weathers.length, updateWeather(), observe())],
    ['ai-test-weather-wind', 0, new THREE.MeshBasicMaterial({ color: 0x75d9e8 }),
      () => text('weatherWind', { wind: text('weatherWind.' + (wind + 1)) }),
      () => text('weatherWind.verb'),
      () => shared ? shared.cycle('weather-dome', 'wind') : (wind = (wind + 1) % winds.length, observe())],
    ['ai-test-weather-pause', 0.8, new THREE.MeshBasicMaterial({ color: 0x76c98b }),
      () => text(precipitating ? 'weatherPause.running' : 'weatherPause.held'),
      () => text(precipitating ? 'weatherPause.hold' : 'weatherPause.resume'),
      () => shared ? shared.toggle('weather-dome', 'precipitating') : (precipitating = !precipitating, observe())]
  ];
  for (const [id, offset, buttonMaterial, name, verb, run] of controls) {
    box(dome.x + offset, 0.79, dome.z + 1.05, 0.26, 0.14, 0.26, buttonMaterial);
    exhibit(id, () => ({
      target: { x: x + dome.x + offset, z: z + dome.z + 1.7 },
      reach: 0.6, name: name(), verb: verb(), run
    }));
  }
  const domePosition = { x: x + dome.x, z: z + dome.z };
  const weatherActive = () => group.visible && isNearby(domePosition);
  hooks.on('frame', dt => {
    if (!weatherActive()) return;
    // Clamp resumed/background-tab frames so weather particles do not jump across the dome.
    const step = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.05);
    weatherTime += step;
    foliage.rotation.z = Math.sin(weatherTime * 1.3) * 0.025 * (1 + wind * 2);
    const rainbowTarget = weather === 1 && precipitating ? 0.72 : 0;
    for (const rainbowMaterial of rainbowMaterials) {
      rainbowMaterial.opacity += (rainbowTarget - rainbowMaterial.opacity) * Math.min(1, step * 1.5);
    }
    // Celebration ends by the clock, not by a state change.
    if (celebrating() !== shownCelebrating) applyQuest();
    const auroraTarget = celebrating() ? 0.55 : 0;
    for (const auroraMaterial of auroraMaterials) {
      auroraMaterial.opacity += (auroraTarget - auroraMaterial.opacity) * Math.min(1, step * 1.5);
    }
    if (!precipitating) return;
    const current = weathers[weather];
    for (let i = 0; i < particleCount; i++) {
      particlePositions[i * 3 + 1] -= current.fall * particleSeeds[i] * step;
      particlePositions[i * 3] +=
        (Math.sin(weatherTime * 2 + i) * current.sway + winds[wind]) * step;
      // Wind pushes particles against the glass, not through it: keep
      // each one inside the dome's radius at its current height.
      const maxRadius = domeParticleMaxRadius(particlePositions[i * 3 + 1]) - 0.02;
      const radiusNow = Math.hypot(particlePositions[i * 3], particlePositions[i * 3 + 2]);
      if (radiusNow > maxRadius && radiusNow > 0) {
        particlePositions[i * 3] *= maxRadius / radiusNow;
        particlePositions[i * 3 + 2] *= maxRadius / radiusNow;
      }
      if (particlePositions[i * 3 + 1] < 0.02) scatter(i, true);
    }
    particleGeometry.attributes.position.needsUpdate = true;
  }, { active: weatherActive });
  nameplate(dome.x - 0.85, 0.4, dome.z + 1.32); // left of the stamp board
}
