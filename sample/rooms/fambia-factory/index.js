import * as THREE from 'three';
import { installFambiaFactoryGameplay } from './gameplay.js';

export const FAMBIA_FACTORY_AREA = 'fambia-factory';
export const FAMBIA_FACTORY_ORIGIN = { x: 400, z: -40 };
export const FAMBIA_FACTORY_SIZE = 512;
const HALF = FAMBIA_FACTORY_SIZE / 2;

export const FAMBIA_FACTORY_BOUNDS = {
  minX: FAMBIA_FACTORY_ORIGIN.x - HALF,
  maxX: FAMBIA_FACTORY_ORIGIN.x + HALF,
  minZ: FAMBIA_FACTORY_ORIGIN.z - HALF,
  maxZ: FAMBIA_FACTORY_ORIGIN.z + HALF
};

// A deliberately spacious, mostly empty industrial plot. Future systems can
// claim areas without having to resize or relocate the whole factory.
export function createFambiaFactoryRoom(root, app) {
  const group = new THREE.Group();
  group.name = 'Fambia Factory';
  root.add(group);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(FAMBIA_FACTORY_SIZE, FAMBIA_FACTORY_SIZE),
    new THREE.MeshStandardMaterial({ color: 0x39434a, roughness: 0.92 })
  );
  floor.name = 'fambia-factory-floor';
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(FAMBIA_FACTORY_ORIGIN.x, -0.025, FAMBIA_FACTORY_ORIGIN.z);
  group.add(floor);

  const grid = new THREE.GridHelper(FAMBIA_FACTORY_SIZE, 128, 0x71808a, 0x52616a);
  grid.position.set(FAMBIA_FACTORY_ORIGIN.x, 0.005, FAMBIA_FACTORY_ORIGIN.z);
  group.add(grid);

  const border = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(FAMBIA_FACTORY_SIZE, 0.2, FAMBIA_FACTORY_SIZE)),
    new THREE.LineBasicMaterial({ color: 0x9aa8ad })
  );
  border.position.set(FAMBIA_FACTORY_ORIGIN.x, 0.1, FAMBIA_FACTORY_ORIGIN.z);
  group.add(border);

  // The initial footprint is intentionally simple; machines and props are
  // added by the room and its companion plugin as the world evolves.
  const colliders = [];
  const gameplayColliders = installFambiaFactoryGameplay({ group, host: app.host, hooks: app.hooks, showToast: app.showToast, t: app.t, origin: FAMBIA_FACTORY_ORIGIN, invalidate: app.invalidate });
  colliders.push(...gameplayColliders);
  const spawn = { x: FAMBIA_FACTORY_ORIGIN.x, z: FAMBIA_FACTORY_ORIGIN.z + 5, yaw: Math.PI };

  const floorSupport = {
    minX: FAMBIA_FACTORY_BOUNDS.minX,
    maxX: FAMBIA_FACTORY_BOUNDS.maxX,
    minZ: FAMBIA_FACTORY_BOUNDS.minZ,
    maxZ: FAMBIA_FACTORY_BOUNDS.maxZ,
    topY: 0
  };
  return { group, colliders, supports: [floorSupport], spawn, bounds: FAMBIA_FACTORY_BOUNDS };
}
