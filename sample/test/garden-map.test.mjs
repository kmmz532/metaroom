import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { flushProceduralTextures } from '../../src/procedural-texture.js';
import { createGarden } from '../rooms/garden/index.js';
import { colliderBottom, colliderTop } from '../../src/physics/collision.js';
import { GARDEN, GARDEN_BOUNDS, GARDEN_ENTRY, DESTINATIONS, unreachableDestinations, walkwayConflicts, narrowWalkways } from '../rooms/garden/layout.js';

test('Garden map has reachable main facilities', () => {
  const previous = globalThis.document;
  globalThis.document = {
    createElement() {
      const canvas = { width: 0, height: 0 };
      const context = new Proxy({}, {
        get(target, key) {
          if (key === 'getImageData' || key === 'createImageData') return () => ({ data: new Uint8ClampedArray(canvas.width * canvas.height * 4) });
          if (key === 'measureText') return text => ({ width: text.length * 10 });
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
    const { colliders, build } = createGarden(group, { loadTextures: false });
    for (const _ of build());
    flushProceduralTextures();
    const issues = [];
    if (colliders.length <= 30) issues.push('Too few colliders: ' + colliders.length);
    for (const id of unreachableDestinations(colliders, GARDEN_BOUNDS, GARDEN_ENTRY, DESTINATIONS)) {
      issues.push('Unreachable destination: ' + id);
    }
    for (const { path, box } of walkwayConflicts(colliders, GARDEN)) {
      console.warn('Walkway clearance warning: ' + path + ' local bounds ' + JSON.stringify({
        minX: box.minX - GARDEN.x, maxX: box.maxX - GARDEN.x,
        minZ: box.minZ - GARDEN.z, maxZ: box.maxZ - GARDEN.z
      }));
    }
    // Furniture must not stand inside other furniture. One prop may use several shapes, so
    // close shapes that share a centre line count as its own parts.
    const centre = b => [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2];
    const samePart = (a, b) => {
      const [ax, az] = centre(a), [bx, bz] = centre(b);
      return Math.min(Math.abs(ax - bx), Math.abs(az - bz)) < 1e-6 && Math.hypot(ax - bx, az - bz) < 0.4;
    };
    // Floors carry other things, and what lies below the ground may be under them.
    const floor = b => b.topY !== undefined && b.topY <= 0.25;
    const apart = (a, b) => colliderTop(a) <= colliderBottom(b) || colliderTop(b) <= colliderBottom(a);
    for (let i = 0; i < colliders.length; i++) {
      for (let j = i + 1; j < colliders.length; j++) {
        const a = colliders[i], b = colliders[j];
        if (floor(a) || floor(b) || apart(a, b)) continue;
        if (Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > 0.02 && Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ) > 0.02 && !samePart(a, b)) {
          issues.push('Overlapping colliders: ' + JSON.stringify([a, b]));
        }
      }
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
