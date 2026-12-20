import * as THREE from 'three';
import { roomPoint } from './layout.js';

export function installWeatherDome({ x, z, group, box, material, canvasTexture, exhibit, hooks, text, wood, trim, colliders, nameplate }) {
  // C: a weather dome in the north-east corner, opposite the rest alcove.
  // Four seasons share one terrarium: falling petals, rain, leaves or snow
  // change the tree and ground with them, and the wind can be raised or the
  // precipitation held still for a closer look.
  const dome = roomPoint('C', 3.6, -3.6);
  box(dome.x, 0.36, dome.z, 2.6, 0.72, 2.6, wood);
  colliders.push({ minX: x + dome.x - 1.3, maxX: x + dome.x + 1.3,
    minZ: z + dome.z - 1.3, maxZ: z + dome.z + 1.3, topY: 0.8 });
  const groundMaterial = material(0x7fae6a);
  const ground = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.08, 32),
    groundMaterial);
  ground.position.set(x + dome.x, 0.76, z + dome.z);
  group.add(ground);
  const pond = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.025, 24),
    new THREE.MeshStandardMaterial({ color: 0x3b82a6, roughness: 0.25 }));
  pond.position.set(x + dome.x + 0.48, 0.81, z + dome.z + 0.42);
  group.add(pond);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.09, 0.78, 10), wood);
  trunk.position.set(x + dome.x - 0.18, 1.16, z + dome.z - 0.12);
  group.add(trunk);
  const foliageMaterial = material(0xf2a7c3);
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
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.03, 8, 48), trim);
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
  const weathers = [
    { particle: 0xf6b8d0, size: 0.045, fall: 0.18, sway: 0.3,
      foliage: 0xf2a7c3, ground: 0x7fae6a },
    { particle: 0x8fd3ff, size: 0.03, fall: 0.95, sway: 0.05,
      foliage: 0x4e9a51, ground: 0x5d7d5a },
    { particle: 0xe08a3c, size: 0.05, fall: 0.28, sway: 0.4,
      foliage: 0xd97742, ground: 0x9a7b4f },
    { particle: 0xffffff, size: 0.04, fall: 0.22, sway: 0.2,
      foliage: 0xdfe9e4, ground: 0xe8f0f2 }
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
    particlePositions[i * 3 + 1] = top ? 1.02 : (i * 53 % 100) / 100;
    particlePositions[i * 3 + 2] = Math.sin(angle) * radius;
    particleSeeds[i] = 0.55 + (i * 29 % 100) / 100;
  };
  for (let i = 0; i < particleCount; i++) scatter(i, false);
  const particleGeometry = new THREE.BufferGeometry();
  particleGeometry.setAttribute('position',
    new THREE.BufferAttribute(particlePositions, 3));
  const particleMaterial = new THREE.PointsMaterial({
    color: weathers[0].particle, size: weathers[0].size,
    transparent: true, opacity: 0.9, depthWrite: false
  });
  const particles = new THREE.Points(particleGeometry, particleMaterial);
  particles.position.set(x + dome.x, 0.82, z + dome.z);
  particles.frustumCulled = false;
  group.add(particles);
  const weatherButton = new THREE.MeshBasicMaterial({ color: weathers[0].particle });
  const updateWeather = () => {
    const current = weathers[weather];
    particleMaterial.color.setHex(current.particle);
    particleMaterial.size = current.size;
    foliageMaterial.color.setHex(current.foliage);
    groundMaterial.color.setHex(current.ground);
    weatherButton.color.setHex(current.particle);
  };
  updateWeather();
  const controls = [
    ['ai-test-weather-dome', -0.8, weatherButton,
      () => text('weather', { season: text('weather.season.' + (weather + 1)) }),
      () => text('weather.verb'),
      () => { weather = (weather + 1) % weathers.length; updateWeather(); }],
    ['ai-test-weather-wind', 0, new THREE.MeshBasicMaterial({ color: 0x75d9e8 }),
      () => text('weatherWind', { wind: text('weatherWind.' + (wind + 1)) }),
      () => text('weatherWind.verb'),
      () => { wind = (wind + 1) % winds.length; }],
    ['ai-test-weather-pause', 0.8, new THREE.MeshBasicMaterial({ color: 0x76c98b }),
      () => text(precipitating ? 'weatherPause.running' : 'weatherPause.held'),
      () => text(precipitating ? 'weatherPause.hold' : 'weatherPause.resume'),
      () => { precipitating = !precipitating; }]
  ];
  for (const [id, offset, buttonMaterial, name, verb, run] of controls) {
    box(dome.x + offset, 0.79, dome.z + 1.05, 0.26, 0.14, 0.26, buttonMaterial);
    exhibit(id, () => ({
      target: { x: x + dome.x + offset, z: z + dome.z + 1.7 },
      reach: 0.6, name: name(), verb: verb(), run
    }));
  }
  hooks.on('frame', dt => {
    if (!group.visible) return;
    weatherTime += dt;
    foliage.rotation.z = Math.sin(weatherTime * 1.3) * 0.025 * (1 + wind * 2);
    const rainbowTarget = weather === 1 && precipitating ? 0.72 : 0;
    for (const rainbowMaterial of rainbowMaterials) {
      rainbowMaterial.opacity += (rainbowTarget - rainbowMaterial.opacity) * Math.min(1, dt * 1.5);
    }
    if (!precipitating) return;
    const current = weathers[weather];
    for (let i = 0; i < particleCount; i++) {
      particlePositions[i * 3 + 1] -= current.fall * particleSeeds[i] * dt;
      particlePositions[i * 3] +=
        (Math.sin(weatherTime * 2 + i) * current.sway + winds[wind]) * dt;
      if (particlePositions[i * 3] > 0.98) particlePositions[i * 3] -= 1.96;
      if (particlePositions[i * 3 + 1] < 0.02) scatter(i, true);
    }
    particleGeometry.attributes.position.needsUpdate = true;
  });
  nameplate(dome.x, 0.4, dome.z + 1.32);
}
