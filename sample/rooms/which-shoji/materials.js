import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
import * as THREE from 'three';
import { proceduralTexture } from 'metaroom/procedural-texture.js';
import { surface } from '../surfaces.js';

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
  // A folding screen: ink pines under drifting clouds of gold leaf, continued over its leaves.
  const screen = proceduralTexture({
    key: 'which-shoji:byobu', size: 512, fill: '#b99a5c',
    paint(ctx, w) {
      for (let y = 0; y < w; y += 64) for (let x = 0; x < w; x += 64) {
        ctx.fillStyle = (x * 7 + y * 3) % 5 < 2 ? '#c2a466' : '#b08f50';
        ctx.fillRect(x + 1, y + 1, 62, 62);
      }
      ctx.fillStyle = '#5d6b4c';
      ctx.beginPath(); ctx.moveTo(0, w); ctx.lineTo(0, 440);
      ctx.bezierCurveTo(130, 380, 210, 470, 330, 430); ctx.bezierCurveTo(410, 405, 460, 440, w, 415);
      ctx.lineTo(w, w); ctx.fill();
      const pine = (x, y, size, lean) => {
        ctx.strokeStyle = '#3a2a20'; ctx.lineCap = 'round'; ctx.lineWidth = size * .16;
        ctx.beginPath(); ctx.moveTo(x, y);
        ctx.bezierCurveTo(x + lean, y - size * .7, x - lean, y - size * 1.2, x + lean * .6, y - size * 2); ctx.stroke();
        for (const [dx, dy, r] of [[-.8, -1.1, .62], [.75, -1.45, .7], [-.35, -1.85, .66], [.35, -2.2, .56]]) {
          ctx.lineWidth = size * .07;
          ctx.beginPath(); ctx.moveTo(x, y + dy * size * .8); ctx.lineTo(x + dx * size, y + dy * size); ctx.stroke();
          ctx.fillStyle = '#26392c';
          for (const [a, b, s] of [[-.5, .06, .55], [0, -.08, .75], [.5, .06, .55]]) {
            ctx.beginPath(); ctx.ellipse(x + (dx + a * r) * size, y + (dy + b) * size, s * r * size, s * r * size * .42, 0, 0, Math.PI * 2); ctx.fill();
          }
        }
      };
      pine(110, 455, 112, 26); pine(395, 450, 86, -22);
      ctx.fillStyle = '#d6bb7d';
      for (const [x, y, s] of [[40, 110, 70], [250, 70, 90], [300, 300, 64], [470, 190, 74]]) {
        for (const [dx, dy, r] of [[-1, .1, .42], [-.3, -.1, .55], [.5, .05, .48], [1.1, .12, .34]]) {
          ctx.beginPath(); ctx.ellipse(x + dx * s, y + dy * s, r * s * 1.3, r * s * .5, 0, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  });
  screen.colorSpace = THREE.SRGBColorSpace;
  // A hanging scroll in ink: a moon over misty hills. Drawn for a sheet twice as tall as it is wide.
  const landscape = proceduralTexture({
    key: 'which-shoji:landscape', size: 256, fill: '#ded3b8',
    paint(ctx, w) {
      ctx.fillStyle = '#f0e8d2'; ctx.beginPath(); ctx.ellipse(168, 58, 36, 18, 0, 0, Math.PI * 2); ctx.fill();
      for (const [y, tall, shade] of [[150, 62, '#a39c88'], [185, 50, '#7b7768'], [222, 34, '#45443c']]) {
        ctx.fillStyle = shade; ctx.beginPath(); ctx.moveTo(0, y + 26);
        for (let x = 0; x <= w; x += 8) ctx.lineTo(x, y - tall * (.5 + .5 * Math.sin(x / 41 + y)) * (.6 + .4 * Math.sin(x / 17 + y * 2)));
        ctx.lineTo(w, y + 26); ctx.fill();
        ctx.fillStyle = '#ded3b8aa'; ctx.fillRect(0, y + 8, w, 20);
      }
      ctx.strokeStyle = '#2d2c27'; ctx.lineWidth = 3;
      for (const [x, y] of [[40, 80], [58, 74], [80, 83]]) { ctx.beginPath(); ctx.moveTo(x - 9, y - 3); ctx.lineTo(x, y); ctx.lineTo(x + 9, y - 4); ctx.stroke(); }
      ctx.fillStyle = '#9c3427'; ctx.fillRect(22, 226, 18, 9);
    }
  });
  // Raked gravel for the dry garden: rings around its three stones. The sheet is 1.95 by 4.3 metres.
  const gravel = proceduralTexture({
    key: 'which-shoji:gravel', size: 512, fill: '#b9b5a6',
    paint(ctx, w) {
      for (let i = 0; i < 9000; i++) {
        ctx.fillStyle = i % 3 ? '#8f8c8055' : '#d8d4c655';
        ctx.fillRect((i * 0.6180339) % 1 * w, (i * 0.4142135) % 1 * w, 3, 1.5);
      }
      const px = w / 1.95, py = w / 4.3;
      const rake = draw => { for (const [shift, color] of [[0, '#7f7b6e'], [2, '#dedacb']]) { ctx.strokeStyle = color; ctx.lineWidth = 1.6; draw(shift); } };
      rake(shift => { for (let x = 6; x < w; x += 15) { ctx.beginPath(); ctx.moveTo(x + shift, 0); ctx.lineTo(x + shift, w); ctx.stroke(); } });
      for (const [x, z, r] of [[.595, 1.25, .40], [1.095, 2.45, .54], [.655, 3.38, .25]]) {
        ctx.fillStyle = '#b3af9f'; ctx.beginPath(); ctx.ellipse(x * px, z * py, (r + .30) * px, (r + .22) * py, 0, 0, Math.PI * 2); ctx.fill();
        rake(shift => { for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.ellipse(x * px + shift, z * py, (r + .04 + i * .052) * px, (r - .04 + i * .052) * py, 0, 0, Math.PI * 2); ctx.stroke(); } });
      }
    }
  });
  for (const map of [landscape, gravel]) map.colorSpace = THREE.SRGBColorSpace;
  const made = (color, kind, options) => surface(material(color, options), kind);
  return {
    tatami: material(0xffffff, { map: tatami }), screen: material(0xffffff, { map: screen, roughness: .7, side: THREE.DoubleSide }),
    wood: made(0x6b4731, 'wood'), dark: made(0x2c211b, 'wood'), lacquer: made(0x3a1a15, 'wood', { roughness: .38 }),
    ceiling: made(0x8c6b48, 'wood'), plaster: made(0xb3a07a, 'earth'),
    paper: made(0xe6dcc2, 'washi'),
    linen: made(0xd9d1bb, 'cloth'), cushion: made(0x7a3030, 'cloth'), bronze: made(0xaa8854, 'brass', { roughness: .5, metalness: .4 }),
    light: material(0xf7ce8e, { emissive: 0xf6a953, emissiveIntensity: .5 }),
    black: material(0x14181a), ink: made(0x2f3831, 'concrete', { roughness: .5 }),
    bathStone: made(0x666a64, 'concrete'), water: made(0x6f9f94, 'water', { roughness: .16, metalness: .15 }),
    gardenStone: made(0x929289, 'concrete'), plant: material(0x3e6341, { roughness: .6 }),
    hinoki: made(0xb48d5c, 'wood'), bamboo: made(0x9c8f52, 'wood', { roughness: .5 }), wicker: made(0x9a7442, 'cloth'),
    copper: made(0x8f5536, 'brass', { roughness: .45, metalness: .5 }), iron: made(0x2b2b2a, 'concrete', { roughness: .55, metalness: .4 }),
    gold: material(0xc39a4c, { roughness: .4, metalness: .5 }), moss: made(0x4b5c2c, 'soil'),
    celadon: material(0x86a08c, { roughness: .22 }), porcelain: material(0xe4e0d4, { roughness: .22 }),
    glaze: made(0x5f3a22, 'earth', { roughness: .25 }), indigo: material(0x2b3f63, { roughness: .28 }),
    indigoCloth: made(0x2f405c, 'cloth'), noren: made(0x2c3d5c, 'cloth', { side: THREE.DoubleSide }),
    outdoors: material(0x8fa08a, { emissive: 0x5d6f5a, emissiveIntensity: .025 }), quilt: made(0x6d2b33, 'cloth'), petal: material(0xa83434, { roughness: .6 }),
    brocade: made(0x4d5a41, 'cloth'), landscape: material(0xffffff, { map: landscape }), gravel: material(0xffffff, { map: gravel })
  };
}

const MINCHO = '"Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", "Noto Serif CJK JP", serif';
// A strip of paper, or with wood: true a plain wooden tag.
export function makeSign(text, { wood = false, background = wood ? '#dcb987' : '#e6dcc4', color = '#221a15', width = 256, height = 256, ruby = '' } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 46; i++) {
    // The grain of the tag, or the fibres of the paper. The steps spread the strokes without a pattern.
    const at = (i * 0.618) % 1, along = (i * 0.414) % 1;
    ctx.strokeStyle = wood ? `rgba(94,62,32,${0.06 + along * 0.14})` : `rgba(120,98,64,${0.06 + along * 0.14})`;
    ctx.lineWidth = wood ? 1 + along * 2 : 1;
    ctx.beginPath();
    if (wood) { ctx.moveTo(0, at * height); ctx.bezierCurveTo(width * .3, at * height + along * 12, width * .6, at * height - along * 10, width, at * height); }
    else { ctx.moveTo(at * width, along * height); ctx.lineTo(at * width + (along - .5) * 46, along * height + (at - .5) * 40); }
    ctx.stroke();
  }
  ctx.fillStyle = color;
  ctx.font = 'bold ' + Math.round(height * .50) + 'px ' + MINCHO;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  if (ruby) {
    ctx.font = 'bold ' + Math.round(height * .24) + 'px ' + MINCHO;
    ctx.fillText(ruby, width / 2, height * .17, width - 30);
    ctx.font = 'bold ' + Math.round(height * .56) + 'px ' + MINCHO;
  }
  ctx.fillText(text, width / 2, height * (ruby ? .60 : .5), width - 30);
  const map = staticCanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map, color: 0xcfc6b4, roughness: .9, side: THREE.DoubleSide });
}

/** Original apparitions revealed through an incorrectly opened shoji. */
export function makePresenceMaterial(kind = 'figure') {
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 256;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#05080b';
  if (kind === 'hands') {
    // Two reaching ink-stained hands, at deliberately uneven heights.
    for (const [x, y, tilt] of [[36, 117, -.25], [90, 79, .25]]) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(tilt);
      ctx.beginPath(); ctx.ellipse(0, 7, 15, 23, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#05080b'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.moveTo(-12 + i * 8, 2);
        ctx.lineTo(-18 + i * 12, -32 - (i % 2) * 9); ctx.stroke();
      }
      ctx.beginPath(); ctx.moveTo(-11, 14); ctx.lineTo(-26, 1); ctx.stroke();
      ctx.lineWidth = 15; ctx.beginPath(); ctx.moveTo(2, 23); ctx.lineTo(10, 123); ctx.stroke();
      ctx.restore();
    }
  } else {
    ctx.beginPath();
    ctx.ellipse(64, 48, 24, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(44, 70); ctx.bezierCurveTo(15, 92, 25, 135, 12, 230);
    ctx.lineTo(116, 230); ctx.bezierCurveTo(95, 148, 115, 100, 84, 70);
    ctx.closePath(); ctx.fill();
    // Long irregular strands, not a duplicate of the hotel's creatures.
    for (let i = 0; i < 7; i++) {
      ctx.beginPath(); ctx.moveTo(39 + i * 8, 40);
      ctx.quadraticCurveTo(28 + i * 11, 99, 27 + i * 12, 139 + i * 4);
      ctx.lineWidth = 4; ctx.strokeStyle = '#05080b'; ctx.stroke();
    }
    if (kind === 'mask') {
      ctx.fillStyle = '#d9d0b7'; ctx.beginPath();
      ctx.ellipse(64, 48, 19, 28, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#151919';
      for (const x of [56, 72]) { ctx.beginPath(); ctx.ellipse(x, 43, 4, 6, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.beginPath(); ctx.ellipse(64, 63, 3, 5, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  const map = staticCanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide });
}
