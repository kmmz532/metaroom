import {contains,localToWorld} from './world-map.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Nested groups hold animated props and remain independent.
export function batchRoom(group) {
  const batches = new Map();
  for (const mesh of [...group.children]) {
    if (!mesh.isMesh || Array.isArray(mesh.material) || mesh.isSkinnedMesh) continue;
    const list = batches.get(mesh.material) ?? [];
    list.push(mesh);
    batches.set(mesh.material, list);
  }
  for (const [material, meshes] of batches) {
    if (meshes.length < 2) continue;
    const parts = meshes.map((mesh) => {
      mesh.updateMatrix();
      return mesh.geometry.clone().applyMatrix4(mesh.matrix);
    });
    const geometry = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    if (!geometry) continue;
    geometry.computeBoundingSphere();
    group.add(new THREE.Mesh(geometry, material));
    for (const mesh of meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
  }
}

// Every fragment evaluates every light. Phones use a smaller pool; the count never changes
// inside the hotel because a new count recompiles all materials.
export const lightPoolSize = () => globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches === false ? 5 : 11;
export function createHotelLights(scene, size = lightPoolSize()) {
  const group = new THREE.Group();
  const point = new THREE.Vector3();
  const lights = Array.from({ length: size }, () => {
    const light = new THREE.PointLight(0xffd3a0, 0, 8, 2);
    group.add(light);
    return light;
  });
  group.visible = false;
  scene.add(group);
  return {
    update(rooms, position) {
      group.visible = true;
      // Prioritize the occupied floor, then nearby fixtures. Keep a bounded pool.
      const local = rooms.find(r=>contains(r.bounds,position));
      const candidates = rooms.flatMap(room => room.lights.map(fixture => ({
        room, fixture, at:localToWorld(room.layout,{x:fixture.x*room.plan.mirror,z:fixture.z})
      }))).map(item=>({...item,distance:Math.hypot(item.at.x-position.x,item.at.z-position.z)})).sort((a,b)=>Number(b.room===local)-Number(a.room===local)||a.distance-b.distance);
      let index = 0;
      for (const {room, fixture, at} of candidates.slice(0, lights.length)) {
        const light = lights[index++];
        if (fixture.mount) light.position.copy(fixture.mount.localToWorld(point.set(0, -0.48, 0)));
        else light.position.set(at.x,fixture.y,at.z);
        light.distance = fixture.range ?? 8;
        light.intensity = room.lightLevel * (fixture.strength ?? 1);
      }
      while (index < lights.length) lights[index++].intensity = 0;
    },
    show() { group.visible = true; },
    hide() {
      group.visible = false;
      for (const light of lights) light.intensity = 0;
    },
    dispose() {
      group.removeFromParent();
      for (const light of lights) light.dispose();
    }
  };
}
