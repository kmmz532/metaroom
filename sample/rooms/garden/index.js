import * as THREE from 'three';
import { freezeStatic, mergeStaticMeshes } from 'metaroom/static-batch.js';
import { createFountainEffects } from './fountain-effects.js';
import { createHotelExterior } from './hotel.js';
import { destinations } from './destinations.js';
import { station } from './station.js';
import { createRyokanExterior } from './ryokan.js';
import { GARDEN } from './layout.js';
import { createGardenMaterials } from './materials.js';
import { createLawnDetail } from './lawn.js';
import { createKit } from './kit.js';
import { FOUNTAIN, LAMPS, entrance, flowerGarden, fountain, mirrorLounge, park, paving, plaza, scatterTrees, stage, stageScreen, westCourts, whiteboard } from './features.js';
import { createLayoutOverlay, reportLayoutIssues } from './diagnostics.js';

export { GARDEN, GARDEN_BOUNDS } from './layout.js';
export { HOTEL_SITE } from './hotel-site.js';

// Builds the garden's meshes, colliders and seats under gardenGroup.
// Lighting follows applyDaylight({ night }) from the daylight plugin.
// The screen and the whiteboard exist at once, for the plugins that use them. The rest is added
// by build(), a generator the area system advances over several frames (world/area-build.js).
export function createGarden(gardenGroup, { loadTextures = true, createWater } = {}) {
  const group = new THREE.Group();
  group.position.set(GARDEN.x, 0, GARDEN.z);
  gardenGroup.add(group);
  const m = createGardenMaterials({ loadTextures });
  const kit = createKit(group, GARDEN, m);

  const screen = stageScreen(kit);
  const boardTexture = whiteboard(kit);
  // Cache the real whiteboard face bounds before batching static geometry.
  group.updateWorldMatrix(true, true);
  const { min, max } = new THREE.Box3().setFromObject(group.getObjectByName('garden-whiteboard'));
  const boardBounds = { minX: min.x, maxX: max.x, minY: min.y, maxY: max.y, minZ: min.z, maxZ: max.z };
  const supports = [];
  const surfaces = [m.grass, m.stone, m.wood, m.tuft];
  for (const mat of surfaces) mat.userData.dayColor = mat.color.clone();
  const nightTint = new THREE.Color(0x657da6);
  let lampLights = [];
  const worldDoors = {}; // the doors to other worlds, by the id in world-gates.js
  let hotel = null, inn = null, subway = null, updateFountain = null, drawMembers = null;
  let night = 0;

  function* build() {
    paving(kit, m);
    yield;
    const addHotel = createHotelExterior(kit, m);
    yield;
    const addRyokan = createRyokanExterior(kit, m);
    yield;
    subway = station(kit, m);
    yield;
    for (const feature of [destinations, plaza, fountain, flowerGarden, park, stage, mirrorLounge, westCourts]) {
      feature(kit, m);
      yield;
    }
    drawMembers = entrance(kit, m);
    yield;
    scatterTrees(kit, m);
    supports.push(...kit.colliders.filter(box => box.topY !== undefined));
    if (import.meta.env?.DEV) reportLayoutIssues(kit.colliders);
    yield;
    freezeStatic([group]);
    yield;
    mergeStaticMeshes([group], new Set());
    yield;
    // Dynamic objects are added after static batching.
    createLawnDetail(group, kit.colliders, m);
    if (import.meta.env?.DEV && new URLSearchParams(location.search).get('garden-layout') === '1') group.add(createLayoutOverlay(kit.colliders));
    hotel = addHotel();
    inn = addRyokan();
    Object.assign(worldDoors, { hotel: hotel.door, shoji: inn.door, station: subway.door });
    // Local light pools avoid adding a shadow-casting light for every lamp.
    lampLights = LAMPS.map(({ x, z }) => {
      const light = new THREE.PointLight(0xffd6a0, 0, 8, 2);
      light.position.set(x, 2.65, z);
      group.add(light);
      return light;
    });
    updateFountain = createFountainEffects(group, FOUNTAIN.x, FOUNTAIN.z, createWater);
    applyDaylight({ night });
  }

  function applyDaylight(state) {
    night = state.night;
    for (const building of [hotel, inn, subway]) building?.night(night);
    m.glow.emissiveIntensity = 0.08 + night * 0.92;
    for (const light of lampLights) light.intensity = night * 10;
    const tint = new THREE.Color(0xffffff).lerp(nightTint, night * 0.65);
    for (const mat of surfaces) mat.color.copy(mat.userData.dayColor).multiply(tint);
  }
  // The downloaded grass is darker than the painted one, so its tint is replaced along with it.
  let detail = null;
  const prepare = () => (detail ??= m.loadDetail().then(() => applyDaylight({ night })));
  function update(dt) {
    if (!gardenGroup.visible) return;
    prepare();
    updateFountain?.(dt);
  }
  return { group, build, worldDoors, prepare, mapBoard: () => group.getObjectByName('garden-map'), colliders: kit.colliders, details: kit.details, supports, seats: kit.seats, update, applyDaylight, boardTexture, boardBounds, screen, updateMembers: rows => drawMembers?.(rows) };
}
