import * as THREE from 'three';

let texture;
export function canvasTexture() {
  if (texture) return texture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  return (texture = new THREE.CanvasTexture(canvas));
}
