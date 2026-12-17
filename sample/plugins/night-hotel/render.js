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

export function createHotelLights(scene) {
  const group = new THREE.Group();
  const point = new THREE.Vector3();
  const lights = Array.from({ length: 11 }, () => {
    const light = new THREE.PointLight(0xffbd76, 0, 8, 2);
    group.add(light);
    return light;
  });
  group.visible = false;
  scene.add(group);
  return {
    update(rooms, position) {
      group.visible = true;
      // Prioritize the occupied floor, then nearby fixtures. Keep a bounded pool.
      const local = rooms.find(r => position.z >= r.bounds.minZ && position.z <= r.bounds.maxZ);
      const candidates = rooms.flatMap(room => room.lights.map(fixture => ({
        room, fixture, distance: Math.hypot(room.centre.x + fixture.x * room.plan.mirror - position.x, room.centre.z + fixture.z - position.z)
      }))).sort((a,b) => Number(b.room === local) - Number(a.room === local) || a.distance-b.distance);
      let index = 0;
      for (const {room, fixture} of candidates.slice(0, lights.length)) {
        const light = lights[index++];
        if (fixture.mount) light.position.copy(fixture.mount.localToWorld(point.set(0, -0.41, 0)));
        else light.position.set(room.centre.x + fixture.x * room.plan.mirror, fixture.y, room.centre.z + fixture.z);
        light.distance = fixture.range ?? 8;
        light.intensity = room.lightLevel * (fixture.strength ?? 1);
      }
      while (index < lights.length) lights[index++].intensity = 0;
    },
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
