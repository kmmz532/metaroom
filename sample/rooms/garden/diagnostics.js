import * as THREE from 'three';
import { GARDEN, GARDEN_BOUNDS, GARDEN_ENTRY, GARDEN_PATHS, DESTINATIONS, walkwayConflicts, unreachableDestinations, reachabilityGrid } from './layout.js';

// Development-only layout checks; they never change collision or rendering.
export function reportLayoutIssues(colliders) {
  for (const collider of colliders) {
    const overlaps = GARDEN_PATHS.some(({ x, z, width: w, depth: d }) =>
      collider.minX < GARDEN.x + x + w / 2 && collider.maxX > GARDEN.x + x - w / 2 &&
      collider.minZ < GARDEN.z + z + d / 2 && collider.maxZ > GARDEN.z + z - d / 2);
    if (overlaps) console.warn('Garden: collider overlaps a path', collider);
  }
  for (const conflict of walkwayConflicts(colliders, GARDEN)) console.warn('Garden walkway obstruction', conflict);
  const unreachable = unreachableDestinations(colliders, GARDEN_BOUNDS, GARDEN_ENTRY, DESTINATIONS);
  if (unreachable.length) console.warn('Garden unreachable destinations', unreachable);
}

// Map overlay enabled with ?garden-layout=1: reachable cells, paths and colliders.
export function createLayoutOverlay(colliders) {
  const debug = new THREE.Group();
  debug.name = 'garden-layout-debug';
  const grid = reachabilityGrid(colliders, GARDEN_BOUNDS, GARDEN_ENTRY);
  const cells = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(grid.step * 0.9, grid.step * 0.9),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.24, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }),
    grid.visited.length
  );
  const marker = new THREE.Object3D();
  marker.rotation.x = -Math.PI / 2;
  const colors = [new THREE.Color(0xff4444), new THREE.Color(0x22cc88), new THREE.Color(0x888888)];
  for (let i = 0; i < grid.visited.length; i++) {
    marker.position.set(grid.x0 + (i % grid.width) * grid.step - GARDEN.x, 0.065, grid.z0 + Math.floor(i / grid.width) * grid.step - GARDEN.z);
    marker.updateMatrix();
    cells.setMatrixAt(i, marker.matrix);
    cells.setColorAt(i, colors[grid.blocked[i] ? 2 : grid.visited[i] ? 1 : 0]);
  }
  debug.add(cells);
  const outline = (x, z, w, d, color) => {
    const points = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([dx, dz]) => new THREE.Vector3(x + dx, 0.09, z + dz));
    debug.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color, depthTest: false })));
  };
  for (const path of GARDEN_PATHS) outline(path.x, path.z, path.width + 0.6, path.depth + 0.6, 0x22dd88);
  const conflicts = new Set(walkwayConflicts(colliders, GARDEN).map(hit => hit.box));
  for (const box of colliders) {
    outline((box.minX + box.maxX) / 2 - GARDEN.x, (box.minZ + box.maxZ) / 2 - GARDEN.z, box.maxX - box.minX, box.maxZ - box.minZ, conflicts.has(box) ? 0xff3333 : 0xffcc55);
  }
  return debug;
}
