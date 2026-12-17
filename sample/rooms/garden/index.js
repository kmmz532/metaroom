import * as THREE from 'three';
export const GARDEN = { x: 0, z: -20, half: 5 };
export function createGarden(gardenGroup){
const grass = new THREE.Mesh(
  new THREE.PlaneGeometry(GARDEN.half * 2, GARDEN.half * 2),
  new THREE.MeshStandardMaterial({ color: 0x4d7c0f })
);
grass.rotation.x = -Math.PI / 2;
grass.position.set(GARDEN.x, 0.002, GARDEN.z);
gardenGroup.add(grass);

}
