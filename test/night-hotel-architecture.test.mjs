import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createHotelRoom, createPalette, hotelRoomSteps, disposeHotel } from '../sample/rooms/night-hotel/index.js';
import { planRoom, roomPositions, ROOM_COUNT } from '../sample/rooms/night-hotel/room-plan.js';

test('the hotel world exposes its room factory and deterministic room plan independently of the plugin', () => {
  for (const factory of [createHotelRoom, createPalette, hotelRoomSteps, disposeHotel]) assert.equal(typeof factory, 'function');
  const positions = roomPositions(42);
  assert.equal(positions.length, ROOM_COUNT);
  assert.deepEqual(positions, roomPositions(42));
  assert.equal(planRoom(42, 1).layout, 'reception');
  assert.equal(planRoom(42, ROOM_COUNT).layout, 'finale');
});

test('hotel world modules must not import game plugins', () => {
  const root = new URL('../sample/rooms/night-hotel/', import.meta.url);
  for (const file of readdirSync(root).filter(name => name.endsWith('.js'))) {
    const source = readFileSync(new URL(file, root), 'utf8');
    const imports = source.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"]([^'"]+)['"]/g);
    for (const [, specifier] of imports) {
      if (!specifier.startsWith('.')) continue;
      const target = new URL(specifier, root).pathname;
      assert.ok(!target.includes('/sample/plugins/'), file + ' imports ' + specifier);
    }
  }
});
