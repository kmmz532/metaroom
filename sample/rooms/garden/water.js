import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water2.js';

export function addFountainWater(group, x, y, z, radius) {
  let quality = 'auto';
  try { quality = localStorage.getItem('sample:water-quality') ?? 'auto'; } catch { /* storage unavailable */ }
  if (quality !== 'high' && !(quality === 'auto' && typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches)) return null;
  const size = quality === 'high' ? 512 : 256;
  const surface = new Water(new THREE.CircleGeometry(radius, 48), {
    color: 0x649eae, scale: 2, flowDirection: new THREE.Vector2(1, 0.4),
    textureWidth: size, textureHeight: size
  });
  surface.rotation.x = -Math.PI / 2;
  surface.position.set(x, y, z);
  const renderWater = surface.onBeforeRender;
  const worldPosition = new THREE.Vector3();
  const cameraPosition = new THREE.Vector3();
  surface.onBeforeRender = function(renderer, scene, camera, ...args) {
    this.getWorldPosition(worldPosition);
    camera.getWorldPosition(cameraPosition);
    if (worldPosition.distanceToSquared(cameraPosition) > 18 * 18) return;
    renderWater.call(this, renderer, scene, camera, ...args);
  };
  group.add(surface);
  return surface;
}
