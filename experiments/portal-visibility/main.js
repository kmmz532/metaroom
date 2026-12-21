import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { measurePortalApertureCandidates } from './visibility.js';

const mount = document.querySelector('#view');
const stats = document.querySelector('#stats');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x111827);
scene.add(new THREE.HemisphereLight(0xe2e8f0, 0x475569, 2));

const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
keyLight.position.set(-5, 9, 7);
scene.add(keyLight);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
mount.append(renderer.domElement);

const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 60);
camera.position.set(0, 2.2, 4.5);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.2, -6);
controls.enableDamping = true;
controls.minDistance = 4;
controls.maxDistance = 11.5;
controls.minAzimuthAngle = -0.45;
controls.maxAzimuthAngle = 0.45;
controls.minPolarAngle = 0.65;
controls.maxPolarAngle = 2.5;
controls.enablePan = false;
controls.update();

const materials = {
  main: new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 }),
  west: new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.85 }),
  east: new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.85 }),
  floor: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.95 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.7 }),
  markerWest: new THREE.MeshStandardMaterial({ color: 0x14b8a6, roughness: 0.65 }),
  markerEast: new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.65 })
};

const areaGroups = new Map();
for (const id of ['main', 'west', 'east']) {
  const group = new THREE.Group();
  group.name = `Area:${id}`;
  areaGroups.set(id, group);
  scene.add(group);
}

function addBox(group, size, position, material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...position);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function addMainRoom() {
  const group = areaGroups.get('main');
  addBox(group, [12, 0.2, 12], [0, -0.1, 0], materials.floor);
  addBox(group, [0.2, 3, 12], [-6, 1.5, 0], materials.main);
  addBox(group, [0.2, 3, 12], [6, 1.5, 0], materials.main);
  addBox(group, [12, 3, 0.2], [0, 1.5, 6], materials.main);

  // Back wall with two real rectangular openings (x = -4..-2 and 2..4).
  addBox(group, [2, 2.3, 0.2], [-5, 1.15, -6], materials.main);
  addBox(group, [4, 2.3, 0.2], [0, 1.15, -6], materials.main);
  addBox(group, [2, 2.3, 0.2], [5, 1.15, -6], materials.main);
  addBox(group, [12, 0.7, 0.2], [0, 2.65, -6], materials.main);
}

function addDestinationRoom(id, x, material, markerMaterial) {
  const group = areaGroups.get(id);
  const centerZ = -11;
  addBox(group, [6, 0.2, 10], [x, -0.1, centerZ], materials.floor);
  addBox(group, [0.2, 3, 10], [x - 3, 1.5, centerZ], material);
  addBox(group, [0.2, 3, 10], [x + 3, 1.5, centerZ], material);
  if (id === 'west') {
    addBox(group, [2.1, 2.3, 0.2], [x - 1.95, 1.15, -16], material);
    addBox(group, [2.1, 2.3, 0.2], [x + 1.95, 1.15, -16], material);
    addBox(group, [1.8, 0.7, 0.2], [x, 2.65, -16], material);
  } else {
    addBox(group, [6, 3, 0.2], [x, 1.5, -16], material);
  }
  addBox(group, [1.1, 1.5, 0.8], [x, 0.75, -9.1], markerMaterial);
  addBox(group, [0.12, 2.3, 0.12], [x - 1.35, 1.15, -15.75], materials.trim);
}

addMainRoom();
addDestinationRoom('west', -3, materials.west, materials.markerWest);
addDestinationRoom('east', 3, materials.east, materials.markerEast);

const innerGroup = new THREE.Group();
innerGroup.name = 'Area:west-inner';
areaGroups.set('west-inner', innerGroup);
scene.add(innerGroup);
addBox(innerGroup, [5.6, 0.2, 8], [-3, -0.1, -20], materials.floor);
addBox(innerGroup, [0.2, 3, 8], [-5.8, 1.5, -20], materials.west);
addBox(innerGroup, [0.2, 3, 8], [-0.2, 1.5, -20], materials.west);
addBox(innerGroup, [5.6, 3, 0.2], [-3, 1.5, -24], materials.west);
addBox(innerGroup, [1.2, 1.6, 0.8], [-3, 0.8, -20], materials.markerWest);

function makeAperture(id, x, z = -6.04, areaId = 'main') {
  const aperture = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2.3),
    new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
  );
  aperture.name = `Aperture:${id}`;
  aperture.position.set(x, 1.15, z);
  aperture.visible = false;
  areaGroups.get(areaId).add(aperture);

  const outlineGeometry = new THREE.EdgesGeometry(new THREE.PlaneGeometry(2.08, 2.38));
  const outlineMaterial = new THREE.LineBasicMaterial({ color: 0x64748b, depthTest: true });
  const outline = new THREE.LineSegments(outlineGeometry, outlineMaterial);
  outline.position.copy(aperture.position);
  outline.position.z += z < -10 ? -0.22 : 0.22;
  areaGroups.get(areaId).add(outline);
  return { aperture, outline, outlineMaterial };
}

const westOpening = makeAperture('to-west', -3);
const eastOpening = makeAperture('to-east', 3);
const innerOpening = makeAperture('to-west-inner', -3, -16.04, 'west');
const portals = [
  { id: 'to-west', areas: ['main', 'west'], ...westOpening },
  { id: 'to-east', areas: ['main', 'east'], ...eastOpening },
  { id: 'to-west-inner', areas: ['west', 'west-inner'], ...innerOpening }
];
const areaIds = [...areaGroups.keys()];

function resize() {
  const width = Math.max(1, mount.clientWidth);
  const height = Math.max(1, mount.clientHeight);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}
const resizeObserver = new ResizeObserver(resize);
resizeObserver.observe(mount);
resize();

let lastStatsAt = 0;
function frame() {
  controls.update();
  const result = measurePortalApertureCandidates({
    camera,
    portals,
    currentAreaId: 'main',
    areaIds
  });

  for (const portal of portals) {
    const candidate = result.frustumPortalIds.includes(portal.id);
    portal.outlineMaterial.color.set(candidate ? 0x22c55e : 0x64748b);
  }

  renderer.render(scene, camera);
  const now = performance.now();
  if (now - lastStatsAt < 120) return;
  lastStatsAt = now;
  stats.textContent = [
    `Current Area: ${result.currentAreaId}`,
    `Aperture frustum candidates: ${result.frustumPortalCount}`,
    `Candidate Areas: ${result.candidateAreaIds.join(', ') || '(none)'}`,
    `Outside frustum: ${result.outsideFrustumPortalIds.join(', ') || '(none)'}`,
    `Unknown aperture: ${result.unknownApertureCount}`,
    `Invalid definitions: ${result.invalidPortalCount}`,
    `Portal traversals: ${result.pathsVisited}`,
    `Traversal limit reached: ${result.truncated ? 'yes' : 'no'}`,
    `Measurement: ${result.searchMs.toFixed(3)} ms`,
    '',
    '※ 候補Areaも含め、すべてのArea Groupは常に表示しています。'
  ].join('\n');
}
renderer.setAnimationLoop(frame);

document.querySelector('#reset').addEventListener('click', () => {
  camera.position.set(0, 2.2, 4.5);
  controls.target.set(0, 1.2, -6);
  controls.update();
});

window.addEventListener('beforeunload', () => {
  renderer.setAnimationLoop(null);
  resizeObserver.disconnect();
  controls.dispose();
  renderer.dispose();
  for (const group of areaGroups.values()) {
    group.traverse(object => {
      object.geometry?.dispose?.();
      if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
      else object.material?.dispose?.();
    });
  }
});
