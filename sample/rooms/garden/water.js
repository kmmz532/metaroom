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
  group.add(surface);
  return surface;
}
