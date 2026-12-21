import * as THREE from 'three';
import { roomPoint } from './layout.js';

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

export function installTidalOrrery({ x, z, group, material, exhibit, hooks, text, colliders, nameplate, shared, isNearby = () => true }) {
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
    const track = addMesh(new THREE.TorusGeometry(config.radius, 0.012, 8, 96), ringMaterial, plane);
    track.rotation.z = 0;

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

  // ひと押しで広がる、薄い潮紋。
  const rippleMaterial = new THREE.MeshBasicMaterial({
    color: 0x83eaff, transparent: true, opacity: 0,
    side: THREE.DoubleSide, depthWrite: false,
  });
  const ripple = addMesh(new THREE.TorusGeometry(0.58, 0.012, 6, 80), rippleMaterial, orrery);
  ripple.rotation.x = Math.PI / 2;
  let rippleLife = 0;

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

  let modeIndex = 0;
  let direction = 1;
  let elapsed = 0;
  const mode = () => MODES[modeIndex];
  const controlTarget = (offsetX) => ({ x: cx + offsetX, z: cz + 1.03 });

  const applyMode = index => {
    modeIndex = index;
    modeButtonMaterial.color.setHex(mode().tint);
    modeButtonMaterial.emissive.setHex(mode().tint);
    coreMaterial.color.setHex(mode().tint);
    coreMaterial.emissive.setHex(mode().tint);
  };
  const applyDirection = value => {
    direction = value;
    directionButtonMaterial.color.setHex(direction > 0 ? 0xf4c46d : 0xe88a9a);
    directionButtonMaterial.emissive.setHex(direction > 0 ? 0x8b5a20 : 0x8b2639);
  };
  shared?.bind('tidal-orrery', state => {
    applyMode(state.mode);
    applyDirection(state.forward ? 1 : -1);
  });
  exhibit('ai-test-tidal-orrery-mode', () => ({
    target: controlTarget(-0.48), reach: 0.9,
    name: text('tidalOrrery.mode', { mode: text('tidalOrrery.mode.' + (modeIndex + 1)) }),
    verb: text('tidalOrrery.mode.verb'),
    run: () => shared ? shared.cycle('tidal-orrery', 'mode') : applyMode((modeIndex + 1) % MODES.length),
  }));

  exhibit('ai-test-tidal-orrery-direction', () => ({
    target: controlTarget(0), reach: 0.9,
    name: text('tidalOrrery.direction', {
      direction: text(direction > 0 ? 'tidalOrrery.direction.forward' : 'tidalOrrery.direction.reverse'),
    }),
    verb: text('tidalOrrery.direction.verb'),
    run: () => shared ? shared.toggle('tidal-orrery', 'forward') : applyDirection(-direction),
  }));

  exhibit('ai-test-tidal-orrery-pulse', () => ({
    target: controlTarget(0.48), reach: 0.9,
    name: text('tidalOrrery.pulse'),
    verb: text('tidalOrrery.pulse.verb'),
    run: () => { rippleLife = 1; },
  }));

  const orreryPosition = { x: x + center.x, z: z + center.z };
  const orreryActive = () => group.visible && isNearby(orreryPosition);
  hooks.on('frame', (dt) => {
    if (!orreryActive()) return;
    const step = Math.min(Math.max(dt, 0), 0.05);
    elapsed += step;
    const current = mode();

    core.rotation.x += step * 0.24;
    core.rotation.y += step * 0.38;
    const breathing = 1 + 0.055 * Math.sin(elapsed * current.rate * 1.4);
    core.scale.setScalar(breathing);
    halo.scale.setScalar(1 + 0.09 * Math.sin(elapsed * current.rate * 1.4 - 0.5));
    halo.material.opacity = 0.16 + 0.09 * (0.5 + 0.5 * Math.sin(elapsed * current.rate * 1.4));

    for (const [index, orbit] of orbitStates.entries()) {
      orbit.spinner.rotation.z += step * orbit.config.speed * current.rate * direction;
      orbit.ringMaterial.emissiveIntensity = 0.18 + 0.16 * (0.5 + 0.5 * Math.sin(elapsed * current.rate + orbit.phase));
      for (const bead of orbit.beads) {
        bead.mesh.position.z = current.swell * Math.sin(elapsed * current.rate * (1 + index * 0.12) + bead.angle + orbit.phase);
      }
    }

    rippleLife = Math.max(0, rippleLife - step * 0.72);
    ripple.scale.setScalar(0.15 + 0.85 * (1 - rippleLife));
    ripple.material.opacity = rippleLife * 0.72;
  }, { active: orreryActive });
}
