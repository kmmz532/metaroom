import * as THREE from 'three';

// Static raster labels should not depend on a live, possibly GPU-backed 2D canvas.
// Keep the source pixels in CPU memory (in texture UV order) instead.
export function staticCanvasTexture(canvas) {
  const { width, height } = canvas;
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const data = new Uint8Array(width * height * 4);
  const stride = width * 4;
  for (let y = 0; y < height; y++)
    data.set(pixels.subarray(y * stride, (y + 1) * stride), (height - 1 - y) * stride);
  const map = new THREE.DataTexture(data, width, height);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.colorSpace = THREE.SRGBColorSpace;
  map.userData.refreshOnResume = true;
  map.needsUpdate = true;
  return map;
}

// Keep a redrawable canvas for mutable textures, and replay its paint function
// if the browser discards the Canvas2D context.
export function restoreCanvasDrawing(texture, repaint) {
  const canvas = texture.image;
  const restore = () => { repaint(); texture.needsUpdate = true; };
  canvas.addEventListener?.('contextrestored', restore);
  texture.addEventListener('dispose', () => canvas.removeEventListener?.('contextrestored', restore));
  return texture;
}

// Foregrounding a mobile PWA can leave a stale GPU copy even when the canvas
// source is still valid. Re-upload each source once, visible objects first,
// in bounded batches. Never touch render targets, videos or ordinary assets.
export function createCanvasTextureRecovery(scene, { pixelBudget = 512 * 1024, textureBudget = 8 } = {}) {
  let queue = [];
  let requested = false;
  function request() { requested = true; }
  function collect() {
    const found = new Set();
    const visit = object => {
      for (const material of [].concat(object.material ?? [])) {
        for (const value of Object.values(material)) {
          if (value?.isTexture && (value.isCanvasTexture || value.userData?.refreshOnResume) &&
              value.image && !value.isRenderTargetTexture && !value.isVideoTexture) found.add(value);
        }
      }
    };
    scene.traverseVisible(visit);
    scene.traverse(visit);
    queue = [...found];
  }
  function update() {
    if (requested) { requested = false; collect(); }
    let pixels = 0, count = 0;
    while (queue.length && count < textureBudget) {
      const texture = queue[0];
      const size = texture.image.width * texture.image.height || 0;
      if (count && pixels + size > pixelBudget) break;
      queue.shift();
      texture.needsUpdate = true;
      pixels += size; count++;
    }
    return count;
  }
  return { request, update };
}
