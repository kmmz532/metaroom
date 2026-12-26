import test from 'node:test';
import assert from 'node:assert/strict';
import { ENTRANCE_THRESHOLD_DEPTH } from '../../extrapack/src/rooms/which-shoji/entrance.js';
import { HOTEL_SITE } from '../rooms/garden/hotel-site.js';
import { GARDEN, GARDEN_BOUNDS, PLACES, GARDEN_PATHS, pathContains } from '../rooms/garden/layout.js';
import { RYOKAN_PORCH_STEP, RYOKAN_SITE } from '../rooms/garden/ryokan-site.js';

test('garden ryokan stone step meets the entrance threshold without overlapping it', () => {
  const threshold = {
    minZ: 0,
    maxZ: ENTRANCE_THRESHOLD_DEPTH,
    minY: 0.20 - 0.06 / 2,
    maxY: 0.20 + 0.06 / 2
  };
  const step = {
    minZ: ENTRANCE_THRESHOLD_DEPTH,
    maxZ: ENTRANCE_THRESHOLD_DEPTH + RYOKAN_PORCH_STEP.depth,
    minY: RYOKAN_PORCH_STEP.y - RYOKAN_PORCH_STEP.height / 2,
    maxY: RYOKAN_PORCH_STEP.y + RYOKAN_PORCH_STEP.height / 2
  };

  assert.equal(threshold.maxZ, step.minZ);
  assert.ok(Math.abs(threshold.maxY - step.maxY) < 1e-12);
  assert.ok(step.maxZ > threshold.maxZ);
});

test('ryokan sits beside hotel inside the garden with a paved accessible forecourt', () => {
  assert.ok(RYOKAN_SITE.x - RYOKAN_SITE.width / 2 > HOTEL_SITE.x + 10.5);
  assert.ok(GARDEN.x + RYOKAN_SITE.x + RYOKAN_SITE.width / 2 < GARDEN_BOUNDS.maxX);
  assert.ok(GARDEN.z + RYOKAN_SITE.z - RYOKAN_SITE.depth / 2 > GARDEN_BOUNDS.minZ);
  assert.ok(GARDEN_PATHS.some(path => pathContains(path, PLACES.ryokan.x, PLACES.ryokan.z)));
});
