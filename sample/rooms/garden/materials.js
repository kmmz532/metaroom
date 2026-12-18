import * as THREE from 'three';
import { proceduralTexture, seededRandom } from 'metaroom/procedural-texture.js';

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

export const material = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...options });

// Replace the procedural maps with Poly Haven PBR sets when they are available.
function loadPbr(name, targets) {
  const loader = new THREE.TextureLoader();
  Promise.all(['color', 'normal', 'roughness'].map(kind =>
    loader.loadAsync(import.meta.env.BASE_URL + 'garden-materials/' + name + '-' + kind + '.jpg')
  )).then(([color, normal, roughness]) => {
    for (const texture of [color, normal, roughness]) {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = 4;
    }
    color.colorSpace = THREE.SRGBColorSpace;
    for (const { mat, normalScale, useRoughness = true } of targets) {
      mat.map = color;
      mat.normalMap = normal;
      if (useRoughness) mat.roughnessMap = roughness;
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
  const m = {
    grass: material(0x64864a, { map: surfaceTexture('grass') }),
    stone: material(0xbcb5a5, { map: stoneMap }),
    wood: material(0x79563b, { map: surfaceTexture('wood') }),
    water: material(0x5599ad, { roughness: 0.24, metalness: 0.15 }),
    basin: material(0xa9aaa1, { map: basinMap, roughness: 0.82 }),
    wetBasin: material(0x858a80, { map: basinMap, roughness: 0.38 }),
    edge: material(0x8d8a7e),
    metal: material(0x39423e),
    soil: material(0x514333),
    gravel: material(0xc9bd9e),
    roof: material(0x52665e),
    stage: material(0x505b61),
    cushion: material(0x537c79),
    accent: material(0xe4c68a),
    glow: material(0xffe5b1, { emissive: 0xffcf85, emissiveIntensity: 0.6 }),
    leaves: [0x426b38, 0x557c40, 0x73934d].map(color => material(color)),
    flowers: [0xd8b75e, 0xd18d9d, 0xe5dfcc].map(color => material(color)),
    tiles: [0xc9c2b4, 0xd4cdbf, 0xbdb7aa, 0xc5bfb2].map(color => material(color, { map: stoneMap }))
  };
  // Downloaded on the first visit, so the lobby never waits for garden textures.
  let loaded = !loadTextures;
  m.loadDetail = () => {
    if (loaded) return;
    loaded = true;
    loadPbr('grass', [{ mat: m.grass, normalScale: 0.65 }]);
    loadPbr('stone', [
      { mat: m.stone, normalScale: 0.65 },
      { mat: m.basin, normalScale: 0.45 },
      { mat: m.wetBasin, normalScale: 0.45, useRoughness: false }
    ]);
  };
  return m;
}
