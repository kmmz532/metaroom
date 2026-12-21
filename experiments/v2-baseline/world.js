// Stable geometry for both the browser and headless regression/benchmark runs.
import * as THREE from 'three';
import { applyDoorAction, createBaselineRuntime, DOOR_ID } from './device-state.js';

export const FIXTURE_VERSION = 1;
export const AREAS = {
  lab: { minX: -6, maxX: 6, minZ: -6, maxZ: 6 },
  annex: { minX: 14, maxX: 22, minZ: -4, maxZ: 4 }
};
export const SPAWNS = {
  lab: { x: 0, z: 4, yaw: Math.PI },
  annex: { x: 18, z: 2.5, yaw: Math.PI }
};
export const PROBES = {
  groundSeat: [-2, 0, -2.3],
  upperSeat: [-2, 3, -2.3],
  boardEdge: [-5, 0, 4.7],
  boardFar: [-5, 0, 2],
  switchFront: [0.85, 0, 2],
  switchBehindWall: [-0.55, 0, 2],
  crate: [5, 0, 3.3],
  labPortal: [5, 0, -4.8],
  annexPortal: [18, 0, -3.3]
};

export function createBaselineWorld(scene = new THREE.Scene(), runtime = createBaselineRuntime()) {
  const areas = Object.fromEntries(Object.entries(AREAS).map(([id, bounds]) => {
    const group = new THREE.Group();
    group.name = id;
    scene.add(group);
    return [id, { bounds, group, colliders: [], supports: [], seats: [] }];
  }));
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const materials = new Map();
  function box(area, name, minX, maxX, minY, maxY, minZ, maxZ, color, { solid = false, support = false } = {}) {
    const data = { minX, maxX, minY, height: maxY, minZ, maxZ };
    if (support) Object.assign(data, { topY: maxY, id: name, levelId: name === 'lab-floor' ? 'ground' : name === 'lab-deck' ? 'upper' : name });
    if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({ color }));
    const mesh = new THREE.Mesh(geometry, materials.get(color));
    mesh.name = name;
    mesh.position.set((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
    mesh.scale.set(maxX - minX, maxY - minY, maxZ - minZ);
    areas[area].group.add(mesh);
    if (solid) areas[area].colliders.push(data);
    if (support) areas[area].supports.push(data);
    return { mesh, data };
  }
  for (const [id, { bounds: b }] of Object.entries(areas)) {
    box(id, id + '-floor', b.minX, b.maxX, -.15, 0, b.minZ, b.maxZ, 0x9ba7ad, { support: true });
    box(id, id + '-west', b.minX, b.minX + .15, 0, 3, b.minZ, b.maxZ, 0x64748b, { solid: true });
    box(id, id + '-east', b.maxX - .15, b.maxX, 0, 3, b.minZ, b.maxZ, 0x64748b, { solid: true });
    box(id, id + '-north', b.minX, b.maxX, 0, 3, b.minZ, b.minZ + .15, 0x64748b, { solid: true });
    box(id, id + '-south', b.minX, b.maxX, 0, 3, b.maxZ - .15, b.maxZ, 0x64748b, { solid: true });
  }
  // Full height below the deck, bounded stairs with a 0.1m rise.
  box('lab', 'lab-deck', -4.5, 4.5, 2.8, 3, -5, -1, 0x64748b, { solid: true, support: true });
  for (let i = 0; i < 30; i++) {
    const z = 5 - (i + 1) * .2;
    box('lab', 'step-' + i, 2.5, 4.1, 0, (i + 1) * .1, z, z + .2, 0xb08968, { solid: true, support: true });
  }
  box('lab', 'upper-rail-west', -4.55, -4.4, 3, 4, -5, -1, 0x475569, { solid: true });
  box('lab', 'upper-rail-front', -4.5, 2.5, 3, 4, -1.1, -1, 0x475569, { solid: true });
  // Two identical seats at the same XZ on different floors.
  for (const [floorY, surfaceId] of [[0, 'lab-floor'], [3, 'lab-deck']]) {
    const id = floorY ? 'upper-seat' : 'ground-seat';
    box('lab', id, -2.45, -1.55, floorY, floorY + .45, -3.35, -2.65, 0x36816d, { solid: true });
    areas.lab.seats.push({ x: -2, z: -3, wz: -3, seatY: floorY + .45, floorY, surfaceId, faceYaw: 0, approachDistance: .65, label: id });
  }
  // A large face, a small switch behind the dividing wall, and a crate.
  const board = box('lab', 'board', -4.4, -.4, .5, 1.7, 5.15, 5.25, 0x244256, { solid: true });
  box('lab', 'partition', -.1, .1, 0, 2.5, 1, 3, 0x916f5a, { solid: true });
  const toggle = box('lab', 'switch', .52, .72, .7, .95, 1.9, 2.1, 0xc9a34f, { solid: true });
  const crate = box('lab', 'crate', 4.7, 5.3, 0, .6, 3.7, 4.3, 0xb08968, { solid: true });
  // A door in an otherwise fixed partition in the annex.
  box('annex', 'door-wall-left', 14, 17.4, 0, 2.6, -.1, .1, 0x64748b, { solid: true });
  box('annex', 'door-wall-right', 18.6, 22, 0, 2.6, -.1, .1, 0x64748b, { solid: true });
  const door = box('annex', 'door', 17.4, 18.6, 0, 2.2, -.1, .1, 0xb08968, { solid: true });
  const doorData = door.data;
  const doorObject = runtime.object(DOOR_ID);
  doorObject.bind(door.mesh);
  doorObject.bind(doorData);
  // Presentation and collision are projections of committed logical state.
  let moved = false;
  function renderDoor(value) {
    door.mesh.visible = !value;
    const index = areas.annex.colliders.indexOf(doorData);
    if (value && index >= 0) areas.annex.colliders.splice(index, 1);
    else if (!value && index < 0) areas.annex.colliders.push(doorData);
  }
  renderDoor(runtime.read(DOOR_ID).state.open);
  const unsubscribe = runtime.subscribe(event => {
    if (event.object.id === DOOR_ID) renderDoor(event.object.state.open);
  });
  let disposed = false;
  function disposePresentation() {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    for (const area of Object.values(areas)) area.group.removeFromParent();
    geometry.dispose();
    for (const material of materials.values()) material.dispose();
  }
  function moveCrate() {
    const dz = moved ? 1.3 : -1.3;
    moved = !moved;
    crate.mesh.position.z += dz;
    crate.data.minZ += dz;
    crate.data.maxZ += dz;
  }
  return { scene, areas, board, toggle, crate, door, runtime, disposePresentation, moveCrate,
    presentationActive: () => !disposed,
    isOpen: () => runtime.read(DOOR_ID).state.open };
}

export function registerBaselineAreas(host, world) {
  for (const [id, area] of Object.entries(world.areas)) {
    host.registries.register('area', id, {
      group: area.group, bounds: area.bounds,
      colliders: () => area.colliders, supports: () => area.supports,
      ceilingAt: pos => id === 'lab' && pos.x >= -4.5 && pos.x <= 4.5 &&
        pos.z >= -5 && pos.z <= -1 && pos.y < 2.8 ? 2.8 : 6
    });
  }
}

export const PORTALS = [
  { id: 'to-annex', from: 'lab', to: 'annex', position: { x: 5, y: 0, z: -4.8 } },
  { id: 'to-lab', from: 'annex', to: 'lab', position: { x: 18, y: 0, z: -3.3 } }
];

// Portal walk-through resolves its arrival through the same Destination
// registry as the place menu when one is provided (V2-04).
export function portalDefinitions(navigation = null) {
  return PORTALS.map(({ id, from, to, position }) => ({
    id, areas: [from, to], anchor: position, reach: .6, name: to, verb: 'Enter',
    teleport: true,
    destination: () => {
      const resolved = navigation?.arrival(to);
      if (resolved?.ok) {
        const [x, , z] = resolved.arrival.position;
        return { x, z };
      }
      return SPAWNS[to];
    },
    facing: () => navigation?.arrival(to)?.arrival?.yaw ?? SPAWNS[to].yaw
  }));
}

// Existing Plugin Host and SharedStates are entry points to the logical state.
export function baselineDevice(world, activeArea, onChange = () => {}, { requestToggle = null } = {}) {
  return {
    id: 'baseline-device',
    setup(context) {
      const { runtime } = world;
      const notify = ({ state, version }) => {
        if (world.presentationActive()) onChange(state.open, version);
      };
      context.onDispose(runtime.subscribe(event => {
        if (event.object.id === DOOR_ID) notify(event.object);
      }));
      notify(runtime.read(DOOR_ID));
      context.shared.define('baseline:door-open', {
        read: world.isOpen,
        apply: value => applyDoorAction(runtime, 'set-open', value),
        validate: value => typeof value === 'boolean'
      });
      const change = () => requestToggle ? requestToggle() : applyDoorAction(runtime, 'toggle');
      const action = (id, area, get) => {
        const available = () => world.presentationActive() && activeArea() === area;
        return context.register('interactable', id, {
          action: () => available() ? { ...get(), available } : null
        });
      };
      action('baseline-board', 'lab', () => ({
        target: world.board.mesh, interactionBounds: world.board.data, reach: 1.1,
        name: 'Board', verb: 'Toggle', run: change
      }));
      action('baseline-switch', 'lab', () => ({
        target: world.toggle.mesh, reach: 1.2, approach: false, name: 'Switch', verb: 'Toggle', run: change
      }));
      action('baseline-crate', 'lab', () => ({
        target: world.crate.mesh, interactionBounds: () => world.crate.data, reach: 1.2,
        name: 'Crate', verb: 'Move', run: world.moveCrate
      }));
      action('baseline-door', 'annex', () => ({
        target: world.door.mesh, interactionBounds: world.door.data, reach: 1.1,
        name: 'Door', verb: 'Toggle', run: change
      }));
      return { count: () => runtime.read(DOOR_ID).version };
    }
  };
}
