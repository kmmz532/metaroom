import * as THREE from 'three';
import { freezeStatic, mergeStaticMeshes } from 'metaroom/static-batch.js';
import { createFountainEffects } from './fountain-effects.js';
import { createHotelExterior } from './hotel.js';
import { GARDEN } from './layout.js';
import { createGardenMaterials, material } from './materials.js';
import { createKit } from './kit.js';
import { FOUNTAIN, LAMPS, entrance, flowerGarden, fountain, mirrorLounge, park, paving, plaza, scatterTrees, stage, westCourts } from './features.js';
import { createLayoutOverlay, reportLayoutIssues } from './diagnostics.js';

export { GARDEN, GARDEN_BOUNDS } from './layout.js';
export { HOTEL_SITE } from './hotel-site.js';

// Builds the garden's meshes, colliders and seats under gardenGroup.
// Lighting follows applyDaylight({ night }) from the daylight plugin.
export function createGarden(gardenGroup, { loadTextures = true, createWater } = {}) {
  const group = new THREE.Group();
  group.position.set(GARDEN.x, 0, GARDEN.z);
  gardenGroup.add(group);
  const m = createGardenMaterials({ loadTextures });
  const kit = createKit(group, GARDEN, m);

  paving(kit, m);
  const hotel = createHotelExterior({ ...kit, material, stone: m.stone, grass: m.grass, leaves: m.leaves, glow: m.glow, flowers: m.flowers, addSeat: kit.seat });
  plaza(kit, m);
  fountain(kit, m);
  flowerGarden(kit, m);
  park(kit, m);
  const screen = stage(kit, m);
  mirrorLounge(kit, m);
  const boardTexture = westCourts(kit, m);
  const updateMembers = entrance(kit, m);
  scatterTrees(kit, m);

  if (import.meta.env?.DEV) reportLayoutIssues(kit.colliders);
  freezeStatic([group]);
  mergeStaticMeshes([group], new Set());
  // Dynamic objects are added after static batching.
  if (import.meta.env?.DEV && new URLSearchParams(location.search).get('garden-layout') === '1') group.add(createLayoutOverlay(kit.colliders));
  const hotelLights = hotel();
  // Local light pools avoid adding a shadow-casting light for every lamp.
  const lampLights = LAMPS.map(({ x, z }) => {
    const light = new THREE.PointLight(0xffd6a0, 0, 8, 2);
    light.position.set(x, 2.65, z);
    group.add(light);
    return light;
  });
  const updateFountain = createFountainEffects(group, FOUNTAIN.x, FOUNTAIN.z, createWater);
  const nightTint = new THREE.Color(0x657da6);
  const surfaces = [m.grass, m.stone, m.wood].map(mat => ({ mat, base: mat.color.clone() }));

  function applyDaylight({ night }) {
    hotelLights(night);
    m.glow.emissiveIntensity = 0.08 + night * 0.92;
    for (const light of lampLights) light.intensity = night * 10;
    const tint = new THREE.Color(0xffffff).lerp(nightTint, night * 0.65);
    for (const { mat, base } of surfaces) mat.color.copy(base).multiply(tint);
  }
  applyDaylight({ night: 0 });
  function update(dt) {
    if (!gardenGroup.visible) return;
    m.loadDetail();
    updateFountain(dt);
  }
  return { group, colliders: kit.colliders, seats: kit.seats, update, applyDaylight, boardTexture, screen, updateMembers };
}
