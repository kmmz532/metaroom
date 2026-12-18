import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water2.js';

export function addFountainWater(group, x, y, z, radius) {
  let quality = 'auto';
  try { quality = localStorage.getItem('sample:water-quality') ?? 'auto'; } catch { /* storage unavailable */ }
  const finePointer = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;
  const reflective = quality === 'high' || (quality === 'auto' && finePointer);
  const size = quality === 'high' ? 512 : 256;
  // Tileable normal maps keep the water independent of network assets.
  const normalMap = (phase) => {
    const n = 64, data = new Uint8Array(n * n * 4);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const u = i / n * Math.PI * 2, v = j / n * Math.PI * 2;
        const dx = .12 * Math.cos(3 * u + 2 * v + phase) + .06 * Math.cos(7 * u - 4 * v);
        const dy = .10 * Math.sin(2 * u - 3 * v + phase) + .05 * Math.sin(4 * u + 7 * v);
        const k = (j * n + i) * 4;
        data[k] = Math.round((dx * .5 + .5) * 255);
        data[k + 1] = Math.round((dy * .5 + .5) * 255);
        data[k + 2] = Math.round((Math.sqrt(1 - dx * dx - dy * dy) * .5 + .5) * 255);
        data[k + 3] = 255;
      }
    }
    const texture = new THREE.DataTexture(data, n, n);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
  };
  if (!reflective) {
    const normal = normalMap(0);
    normal.repeat.set(3, 3);
    const surface = new THREE.Mesh(new THREE.CircleGeometry(radius, 48), new THREE.MeshPhysicalMaterial({
      color: 0x79a8b0, roughness: .22, metalness: 0, clearcoat: .8,
      normalMap: normal, normalScale: new THREE.Vector2(.65, .65)
    }));
    surface.rotation.x = -Math.PI / 2;
    surface.position.set(x, y, z);
    surface.onBeforeRender = () => {
      const time = performance.now() * .000035;
      normal.offset.set(time % 1, (time * .4) % 1);
    };
    group.add(surface);
    return surface;
  }
  const surface = new Water(new THREE.CircleGeometry(radius, 48), {
    color: 0xb5d1d2, scale: 0.8, flowSpeed: 0.035, reflectivity: 0.025,
    flowDirection: new THREE.Vector2(1, 0.4),
    textureWidth: size, textureHeight: size,
    normalMap0: normalMap(0), normalMap1: normalMap(2.1)
  });
  surface.rotation.x = -Math.PI / 2;
  surface.position.set(x, y, z);
  const renderWater = surface.onBeforeRender;
  const worldPosition = new THREE.Vector3();
  const cameraPosition = new THREE.Vector3();
  surface.onBeforeRender = function(renderer, scene, camera, ...args) {
    this.getWorldPosition(worldPosition);
    camera.getWorldPosition(cameraPosition);
    if (worldPosition.distanceToSquared(cameraPosition) > 18 * 18 && this.userData.lastWaterFrame !== undefined && renderer.info.render.frame - this.userData.lastWaterFrame < 12) return;
    this.userData.lastWaterFrame = renderer.info.render.frame;
    renderWater.call(this, renderer, scene, camera, ...args);
  };
  group.add(surface);
  return surface;
}
