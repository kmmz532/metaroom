import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createGarden, GARDEN, HOTEL_SITE } from '../sample/rooms/garden/index.js';
import { unreachableDestinations, walkwayConflicts, narrowWalkways } from '../sample/rooms/garden/layout.js';

test('Garden map has reachable main facilities', () => {
  const previous = globalThis.document;
  globalThis.document = {
    createElement() {
      const canvas = { width: 0, height: 0 };
      const context = new Proxy({}, {
        get(target, key) {
          if (key === 'getImageData') return () => ({ data: new Uint8ClampedArray(canvas.width * canvas.height * 4) });
          if (key === 'createRadialGradient' || key === 'createLinearGradient') return () => ({ addColorStop() {} });
          return target[key] ?? (() => {});
        }
      });
      canvas.getContext = () => context;
      return canvas;
    }
  };
  try {
    const group = new THREE.Group();
    const { colliders } = createGarden(group, { loadTextures: false });
    const issues = [];
    if (colliders.length <= 30) issues.push('Too few colliders: ' + colliders.length);
    const bounds = { minX: GARDEN.x - GARDEN.half, maxX: GARDEN.x + GARDEN.half, minZ: GARDEN.z - GARDEN.north, maxZ: GARDEN.z + GARDEN.half };
    const destinations = [
      { id: 'plaza', x: 0, z: 0 },
      { id: 'hotel', x: HOTEL_SITE.x, z: HOTEL_SITE.z + 3.5 },
      { id: 'clubroom', x: 3, z: -22 },
      { id: 'stage', x: 8.5, z: 16 },
      { id: 'mirror', x: 16, z: 0 }
    ].map(p => ({ ...p, x: p.x + GARDEN.x, z: p.z + GARDEN.z }));
    for (const id of unreachableDestinations(colliders, bounds, { x: GARDEN.x, z: GARDEN.z + GARDEN.half - 1 }, destinations)) {
      issues.push('Unreachable destination: ' + id);
    }
    for (const { path, box } of walkwayConflicts(colliders, GARDEN)) {
      console.warn('Walkway clearance warning: ' + path + ' local bounds ' + JSON.stringify({
        minX: box.minX - GARDEN.x, maxX: box.maxX - GARDEN.x,
        minZ: box.minZ - GARDEN.z, maxZ: box.maxZ - GARDEN.z
      }));
    }
    for (const hit of narrowWalkways(colliders, GARDEN)) {
      issues.push('Insufficient walkway width: ' + JSON.stringify(hit));
    }
    assert.equal(issues.length, 0, issues.join('\n'));
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});
