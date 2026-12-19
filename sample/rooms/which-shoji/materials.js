import * as THREE from 'three';
import { proceduralTexture } from 'metaroom/procedural-texture.js';

const material = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: .88, ...options });
export function createShojiMaterials() {
  const tatami = proceduralTexture({
    key: 'which-shoji:tatami', size: 256, fill: '#b5ad78',
    paint(ctx, w) {
      const h = w;
      // Fine alternating woven rush strands; two dark fabric edges.
      for (let y = 0; y < h; y += 3) {
        ctx.fillStyle = y % 6 ? '#c1b784' : '#9d9b69';
        ctx.fillRect(0, y, w, 1);
        for (let x = (y % 6) * 4; x < w; x += 13) {
          ctx.fillStyle = '#7e815b55';
          ctx.fillRect(x, y + 1, 1, 2);
        }
      }
      ctx.fillStyle = '#394b38';
      ctx.fillRect(0, 0, 8, h);
      ctx.fillRect(w - 8, 0, 8, h);
    }
  });
  tatami.colorSpace = THREE.SRGBColorSpace;
  return {
    tatami: material(0xffffff, { map: tatami }),
    wood: material(0x76503a), dark: material(0x382b23), lacquer: material(0x482d23),
    plaster: material(0xc6bca0), paper: material(0xeee3c6),
    linen: material(0xd9d1bb), cushion: material(0x526a61), bronze: material(0xaa8854),
    light: material(0xf7ce8e, { emissive: 0xf6a953, emissiveIntensity: .5 }),
    black: material(0x15191b), ink: material(0x2f3831)
  };
}

export function makeSign(text, { background = '#e6d9bb', color = '#372a22', width = 256, height = 256 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#8d7754';
  ctx.lineWidth = 5;
  ctx.strokeRect(10, 10, width - 20, height - 20);
  ctx.fillStyle = color;
  ctx.font = 'bold ' + Math.round(height * .50) + 'px serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text, width / 2, height / 2, width - 30);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide });
}
