import * as THREE from 'three';

// Painted canvas textures shared by the Ai test room exhibits.
// Each texture is drawn once when the exhibit is installed, so runtime cost stays low.

export function canvasTexture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d', { willReadFrequently: true }), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// Small seeded generator, so a given texture looks the same on every load.
function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Warm wood with fine grain lines, for table tops and frames.
export function woodTexture() {
  return canvasTexture(512, 256, (ctx, w, h) => {
    const rand = seededRandom(7);
    ctx.fillStyle = '#7a5235';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      const y0 = rand() * h;
      const amp = 4 + rand() * 10;
      const freq = 0.01 + rand() * 0.02;
      const phase = rand() * 6;
      const shade = 40 + Math.floor(rand() * 30);
      ctx.strokeStyle = `rgba(${shade}, ${shade / 2 | 0}, 12, ${(0.15 + rand() * 0.25).toFixed(2)})`;
      ctx.lineWidth = 0.5 + rand() * 2;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 8) {
        const y = y0 + Math.sin(x * freq + phase) * amp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  });
}

// Night sky with stars and a few warm specks, for translucent shades.
export function starSkyTexture() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    const rand = seededRandom(21);
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0b1630');
    sky.addColorStop(1, '#2a3f73');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const warm = rand() < 0.15;
      ctx.fillStyle = warm ? '#ffe2a0' : '#dfe9ff';
      ctx.globalAlpha = 0.4 + rand() * 0.6;
      ctx.beginPath();
      ctx.arc(rand() * w, rand() * h, 0.6 + rand() * (warm ? 2.4 : 1.6), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  });
}

// Dark green felt with pegs' slot labels along the bottom, for the Peg Drop board.
// Units: width and height are in metres, and the canvas uses 320 px per metre.
export function pegBoardTexture({ values, slotH, width, height }) {
  const scale = 320;
  return canvasTexture(width * scale, height * scale, (ctx, w, h) => {
    const rand = seededRandom(11);
    const felt = ctx.createLinearGradient(0, 0, 0, h);
    felt.addColorStop(0, '#1f5a44');
    felt.addColorStop(1, '#173f31');
    ctx.fillStyle = felt;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(rand() * w, rand() * h, 2, 2);
    }
    const slotW = w / values.length;
    values.forEach((value, i) => {
      const cx = slotW * (i + 0.5);
      ctx.strokeStyle = 'rgba(216, 194, 122, 0.8)';
      ctx.lineWidth = 3;
      if (i > 0) {
        ctx.beginPath();
        ctx.moveTo(slotW * i, h - slotH * scale);
        ctx.lineTo(slotW * i, h);
        ctx.stroke();
      }
      ctx.fillStyle = value === 0 ? '#9fb3a8' : '#ffe2a0';
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(value), cx, h - slotH * scale * 0.35);
    });
  });
}
