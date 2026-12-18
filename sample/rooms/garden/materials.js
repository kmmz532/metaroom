import * as THREE from 'three';
import { normalMapFrom, proceduralTexture, seededRandom } from 'metaroom/procedural-texture.js';

// Procedural greyscale detail, tinted by the material colour. Painted when the
// browser is idle and replaced by the downloaded PBR maps when they arrive.
function surfaceTexture(kind) {
  return proceduralTexture({ key: 'garden:' + kind, fill: '#c8c8c8', paint(ctx) {
    const random = seededRandom(1947);
    ctx.fillStyle = '#dedede';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      const x = random() * 256;
      const y = random() * 256;
      const shade = Math.floor(155 + random() * 100);
      ctx.fillStyle = 'rgb(' + shade + ',' + shade + ',' + shade + ')';
      if (kind === 'grass') ctx.fillRect(x, y, 1 + random() * 2, 2 + random() * 5);
      else if (kind === 'wood') ctx.fillRect(x, y, 8 + random() * 48, 0.5 + random() * 1.5);
      else ctx.fillRect(x, y, 1 + random() * 3, 1 + random() * 3);
    }
    if (kind === 'wood') {
      ctx.strokeStyle = '#55555525';
      for (let i = 0; i < 35; i++) {
        const y = random() * 256;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(85, y - 6, 170, y + 6, 256, y);
        ctx.stroke();
      }
    }
    if (kind === 'stone') {
      ctx.strokeStyle = '#77777735';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, 256, 256);
    }
  } });
}

// Plain weave for upholstery. Cushion UVs are in metres.
const weaveTexture = () => {
  const map = proceduralTexture({ key: 'garden:weave', size: 128, fill: '#c8c8c8', paint(ctx) {
    const random = seededRandom(12);
    const step = 8;
    for (let y = 0; y < 128; y += step) for (let x = 0; x < 128; x += step) {
      const over = (x + y) / step % 2 === 0;
      const shade = (over ? 205 : 165) + random() * 35;
      ctx.fillStyle = `rgb(${[shade, shade, shade].map(Math.floor)})`;
      ctx.fillRect(x, y, step, step);
      ctx.fillStyle = '#00000026';
      if (over) ctx.fillRect(x, y + step - 2, step, 2);
      else ctx.fillRect(x + step - 2, y, 2, step);
    }
  } }).clone();
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(10, 10);
  return map;
};

const leafShape = (ctx, x, y, length, angle) => {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, -length / 2);
  ctx.quadraticCurveTo(length * 0.42, 0, 0, length / 2);
  ctx.quadraticCurveTo(-length * 0.42, 0, 0, -length / 2);
  ctx.fill();
  ctx.restore();
};
const grey = value => 'rgb(' + [value, value, value].map(Math.floor) + ')';

// A sprig of leaves on a transparent ground, for the foliage cards.
const leafTexture = () => proceduralTexture({ key: 'garden:leaves', fill: 'rgba(0,0,0,0)', paint(ctx) {
  const random = seededRandom(402);
  for (let i = 0; i < 130; i++) {
    const angle = random() * Math.PI * 2, distance = Math.sqrt(random()) * 100;
    ctx.fillStyle = grey(120 + (i / 130) * 90 + random() * 45);
    leafShape(ctx, 128 + Math.cos(angle) * distance, 128 + Math.sin(angle) * distance, 30 + random() * 16, angle + Math.PI / 2 + (random() - 0.5) * 1.6);
  }
} });

// The same leaves, closely packed, for the body of the hedge.
const hedgeTexture = () => proceduralTexture({ key: 'garden:hedge', fill: '#808080', paint(ctx) {
  const random = seededRandom(77);
  ctx.fillStyle = '#4c4c4c';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const x = random() * 256, y = random() * 256, length = 18 + random() * 12, angle = random() * Math.PI * 2;
    ctx.fillStyle = grey(95 + (i / 900) * 90 + random() * 60);
    // Repeated across the edges so the tile has no seam.
    for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) leafShape(ctx, x + dx, y + dy, length, angle);
  }
} });

// Vertical ridges, so trunks do not show rings.
const barkTexture = () => proceduralTexture({ key: 'garden:bark', fill: '#a0a0a0', paint(ctx) {
  const random = seededRandom(58);
  ctx.fillStyle = '#9a9a9a';
  ctx.fillRect(0, 0, 256, 256);
  ctx.globalAlpha = 0.5;
  for (let i = 0; i < 1500; i++) {
    ctx.fillStyle = grey(70 + random() * 160);
    ctx.fillRect(random() * 256, random() * 256, 1 + random() * 4, 14 + random() * 60);
  }
  ctx.globalAlpha = 1;
} });

// Leaf normals describe the crown, so both faces of a leaf are lit alike.
function litFromCrown(shader) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
    THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));
}

export const material = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...options });

function masonryTexture(kind) {
  return proceduralTexture({ key: 'hotel:' + kind, size: 512, fill: '#b4b4b4', paint(ctx) {
    const random = seededRandom(731);
    const rows = kind === 'roof' ? 16 : kind === 'brick' ? 12 : 6;
    const cols = kind === 'stone' ? 4 : 8;
    const w = 512 / cols, h = 512 / rows;
    ctx.fillStyle = '#777777';
    ctx.fillRect(0, 0, 512, 512);
    for (let row = 0; row < rows; row++) {
      for (let col = -1; col <= cols; col++) {
        const x = col * w + (row % 2) * w / 2, y = row * h;
        const shade = Math.floor(175 + random() * 65);
        ctx.fillStyle = 'rgb(' + shade + ',' + shade + ',' + shade + ')';
        ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
        ctx.fillStyle = '#ffffff22'; ctx.fillRect(x + 2, y + 2, w - 4, 2);
        ctx.fillStyle = '#00000033'; ctx.fillRect(x + 2, y + h - 4, w - 4, 2);
      }
    }
    for (let i = 0; i < 16000; i++) {
      ctx.fillStyle = random() > .5 ? '#ffffff12' : '#00000012';
      ctx.fillRect(random() * 512, random() * 512, 1 + random() * 3, 1 + random() * 2);
    }
  } });
}

export function masonryMaterial(kind, color) {
  const map = masonryTexture(kind);
  const normalMap = normalMapFrom(map, { key: 'hotel:' + kind + ':normal' });
  const roughnessMap = map.clone();
  roughnessMap.colorSpace = THREE.NoColorSpace;
  return material(color, { map, normalMap, roughnessMap, roughness: 1 });
}

// Replace the procedural maps with Poly Haven PBR sets when they are available.
function loadPbr(name, targets) {
  const loader = new THREE.TextureLoader();
  return Promise.all(['color', 'normal', 'roughness'].map(kind =>
    loader.loadAsync(import.meta.env.BASE_URL + 'garden-materials/' + name + '-' + kind + '.jpg')
  )).then(([color, normal, roughness]) => {
    for (const texture of [color, normal, roughness]) {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = 4;
    }
    color.colorSpace = THREE.SRGBColorSpace;
    for (const { mat, normalScale, dayColor } of targets) {
      mat.map = color;
      if (dayColor) mat.userData.dayColor = dayColor;
      mat.normalMap = normal;
      mat.roughnessMap = roughness;
      mat.normalScale.set(normalScale, normalScale);
      mat.needsUpdate = true;
    }
  }).catch(() => { /* retain procedural offline fallback */ });
}

export function createGardenMaterials({ loadTextures = true } = {}) {
  const stoneMap = surfaceTexture('stone');
  // Same pixels as the paving, repeated twice as often on the round basin.
  const basinMap = stoneMap.clone();
  basinMap.repeat.set(2, 2);
  const foliage = { map: leafTexture(), alphaTest: 0.5, side: THREE.DoubleSide, onBeforeCompile: litFromCrown };
  const weave = weaveTexture();
  const m = {
    grass: material(0x64864a, { map: surfaceTexture('grass') }),
    tuft: material(0x8fb35c),
    hedge: material(0x5f8a4c, { map: hedgeTexture() }),
    stone: material(0xbcb5a5, { map: stoneMap }),
    wood: material(0x79563b, { map: surfaceTexture('wood') }),
    bark: material(0x7d644c, { map: barkTexture(), roughness: 1 }),
    water: material(0x5599ad, { roughness: 0.24, metalness: 0.15 }),
    basin: material(0xc9c8bd, { map: basinMap, roughness: 0.82 }),
    wetBasin: material(0xa4a8a0, { map: basinMap, roughness: 0.38 }),
    edge: material(0x8d8a7e),
    planterEdge: masonryMaterial('stone', 0x8d8a7e),
    metal: material(0x39423e),
    soil: material(0x514333),
    gravel: material(0xc9bd9e),
    roof: material(0x52665e),
    stage: material(0x505b61),
    trimLight: material(0x8d979b, { roughness: 0.45, metalness: 0.35 }),
    speaker: material(0x22272a, { roughness: 0.7 }),
    cushion: material(0x6a9a95, { map: weave, roughness: 0.95 }),
    piping: material(0xd9d2bf, { roughness: 0.9 }),
    accentCushion: material(0xd99a5b, { map: weave, roughness: 0.95 }),
    paleCushion: material(0xe9e0cc, { map: weave, roughness: 0.95 }),
    accent: material(0xe4c68a),
    glow: material(0xffe5b1, { emissive: 0xffcf85, emissiveIntensity: 0.6 }),
    leaves: [0x5d9149, 0x74a153, 0x8fae5c].map(color => material(color, foliage)),
    leafCores: [0x2c4a26, 0x365429, 0x44602e].map(color => material(color)),
    flowers: [0xe8bd4a, 0xe08aa2, 0xf3eedf].map(color => material(color, { side: THREE.DoubleSide })),
    pollen: material(0xb9822c),
    tiles: [0xc9c2b4, 0xd4cdbf, 0xbdb7aa, 0xc5bfb2].map(color => material(color, { map: stoneMap }))
  };
  // Downloaded once the lobby is running (area prepare) or on the first visit.
  let loaded = loadTextures ? null : Promise.resolve();
  m.loadDetail = () => {
    loaded ??= Promise.all([
      loadPbr('grass', [{ mat: m.grass, normalScale: 0.65, dayColor: new THREE.Color(0x64864a).multiplyScalar(4) }]),
      loadPbr('stone', [
        { mat: m.stone, normalScale: 0.65, dayColor: new THREE.Color(0xbcb5a5).multiplyScalar(1.7) }
      ])
    ]);
    return loaded;
  };
  return m;
}
