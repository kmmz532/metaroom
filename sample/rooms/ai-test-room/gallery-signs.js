import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
import { attachToWall, nearbyMeshes } from 'metaroom/world/shape-probe.js';
import * as THREE from 'three';
import { ROOMS, ROOM_SIZE, roomPoint } from './layout.js';

// 銘板と看板は、おおよその位置と向きで置いて plaques に加える。全展示を置いた後に mountPlaques が表面へ付ける。
// 付ける面がなければ、下の面まで支柱を立てる
export function mountPlaques(plaques, root, postMaterial) {
  const missed = attachToWall(plaques, { root, keepYaw: true, reach: 0.4 });
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  for (const plaque of missed) {
    const back = plaque.localToWorld(new THREE.Vector3(0, 0, -0.035));
    ray.set(back, down);
    const [ground] = ray.intersectObjects(nearbyMeshes(root, back, 3, plaque), false);
    if (!ground) continue;
    const height = ground.distance + 0.05;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, height, 0.03), postMaterial);
    post.position.set(back.x, back.y + 0.05 - height / 2, back.z);
    post.rotation.y = plaque.rotation.y;
    root.attach(post);
  }
}

export function createGalleryCredits({ x, z, group, wood, plaques }) {
  // A little wooden nameplate for exhibits Muse built in this room, so
  // visitors can tell whose work they are looking at.
  const nameplate = (dx, y, dz, rotationY = 0, label = 'Muse 作') => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 160;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#f7ecd2';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#79583e';
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 496, 144);
    // A small orbital mark that also suits the astronomy exhibits.
    ctx.strokeStyle = '#1d6f8e';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(82, 80, 46, 0, Math.PI * 2);
    ctx.stroke();
    for (const scale of [0.45, 0.85]) {
      ctx.beginPath();
      ctx.ellipse(82, 80, 46 * scale, 46, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(36, 80);
    ctx.lineTo(128, 80);
    ctx.stroke();
    ctx.fillStyle = '#3d2c1e';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const lines = String(label).split('\n').filter(Boolean).slice(0, 2);
    if (lines.length > 1) {
      ctx.font = 'bold 32px sans-serif';
      ctx.fillText(lines[0], 160, 62, 330);
      ctx.fillText(lines[1], 160, 116, 330);
    } else {
      ctx.font = 'bold 58px sans-serif';
      ctx.fillText(lines[0] || 'Muse 作', 160, 88, 330);
    }
    const texture = staticCanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const face = new THREE.MeshBasicMaterial({ map: texture });
    const plaque = new THREE.Group();
    const backing = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.26, 0.04), wood);
    plaque.add(backing);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.23), face);
    front.position.z = 0.025;
    plaque.add(front);
    plaque.position.set(x + dx, y, z + dz);
    plaque.rotation.y = rotationY;
    group.add(plaque);
    plaques.push(plaque);
  };
  // Shared GPT credit material; each plaque is placed on its exhibit or nearby wall.
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 128;
  const paintCredit = (ctx, w, h) => {
    ctx.fillStyle = '#20313b';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#8ab8c1';
    ctx.lineWidth = 5;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.fillStyle = '#e7f5f5';
    ctx.font = 'bold 54px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('by GPT', w / 2, h / 2);
  };
  paintCredit(canvas.getContext('2d', { willReadFrequently: true }), canvas.width, canvas.height);
  const texture = staticCanvasTexture(canvas);
  texture.anisotropy = 4;
  const gptCredit = new THREE.MeshBasicMaterial({ map: texture });
  const creditGeometry = new THREE.PlaneGeometry(0.66, 0.22);
  const credit = (dx, y, dz, yaw = 0) => {
    const plaque = new THREE.Mesh(creditGeometry, gptCredit);
    plaque.position.set(x + dx, y, z + dz);
    plaque.rotation.y = yaw;
    group.add(plaque);
    plaques.push(plaque);
  };
  return { nameplate, credit };
}

export function installGallerySigns({ x, z, group, box, frame, exhibit, text, plaques }) {
  // Gallery signs and atlas variants are immutable raster artwork. Keep their
  // pixels available when a mobile browser discards its canvas context.
  const canvasTexture = (width, height, paint) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    paint(canvas.getContext('2d', { willReadFrequently: true }), width, height);
    const texture = staticCanvasTexture(canvas);
    texture.anisotropy = 4;
    return texture;
  };
  // G: a quiet star atlas on the east wall, opposite the garden approach.
  // The curves are a stylised orbital artwork, not an astronomical map.
  {
    const atlas = roomPoint('G', 5.78, 0);
    const atlasModes = ['ORBITAL ATLAS', 'POLAR BLOOM', 'WAVE FIELD', 'WAVE FIELD: LONG', 'WAVE FIELD: WIDE'];
    const textures = atlasModes.map((mode, variant) => canvasTexture(768, 512, (ctx, w, h) => {
      ctx.fillStyle = '#101e2d';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#526a72';
      ctx.lineWidth = 3;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.save();
      ctx.translate(w / 2, h / 2 - 12);
      if (variant >= 2) {
        // Two coherent point sources: compare wavelength and source separation.
        const halfSeparation = variant === 4 ? 165 : 105;
        const waveNumber = variant === 3 ? 0.0475 : 0.095;
        for (let py = -180; py <= 180; py += 6) {
          for (let px = -300; px <= 300; px += 6) {
            const phaseA = Math.hypot(px + halfSeparation, py) * waveNumber;
            const phaseB = Math.hypot(px - halfSeparation, py) * waveNumber;
            // Time-averaged intensity, normalized to the constructive maximum.
            const intensity = (1 + Math.cos(phaseA - phaseB)) / 2;
            ctx.fillStyle = `rgba(111, 211, 224, ${intensity * 0.85})`;
            ctx.fillRect(px, py, 5, 5);
          }
        }
        for (const sourceX of [-halfSeparation, halfSeparation]) {
          ctx.fillStyle = '#f5dc75';
          ctx.beginPath();
          ctx.arc(sourceX, 0, 6, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        for (let i = 0; i < 7; i++) {
          ctx.strokeStyle = i % 2 ? '#527c91' : '#a18c65';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(0, 0, 90 + i * 34, 30 + i * 13, i * Math.PI / 7 + variant * 0.4, 0, Math.PI * 2);
          ctx.stroke();
        }
        for (let i = 0; i < 65; i++) {
          const angle = i * 2.399963;
          const radius = 20 + Math.sqrt(i / 65) * 205 * (variant === 1 ? 0.65 + 0.35 * Math.cos(angle * 5) : 1);
          ctx.fillStyle = i % 5 === 0 ? '#f5dc75' : '#cfe8ff';
          ctx.beginPath();
          ctx.arc(Math.cos(angle) * radius, Math.sin(angle) * radius * 0.76, i % 5 === 0 ? 4 : 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
      ctx.fillStyle = '#cfe8ff';
      ctx.font = '24px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(mode + '  /  by GPT', w / 2, h - 30);
      if (variant >= 2) {
        ctx.font = '16px sans-serif';
        ctx.fillText('Bright: constructive / Dark: destructive', w / 2, h - 58);
        ctx.fillText(variant === 3 ? 'Double wavelength' : variant === 4 ? 'Wider source spacing' : 'Reference wavelength and spacing', w / 2, 34);
      }
    }));
    box(atlas.x + 0.07, 1.55, atlas.z, 0.12, 1.65, 2.45, frame);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.34, 1.56),
      new THREE.MeshBasicMaterial({ map: textures[0] }));
    panel.position.set(x + atlas.x - 0.01, 1.55, z + atlas.z);
    panel.rotation.y = -Math.PI / 2;
    group.add(panel);
    let modeIndex = 0;
    exhibit('ai-test-orbital-atlas', () => ({
      target: panel.position,
      reach: 2,
      name: modeIndex < 3 ? text('orbitalAtlas.' + (modeIndex + 1)) : atlasModes[modeIndex],
      verb: text('orbitalAtlas.verb'),
      run: () => {
        modeIndex = (modeIndex + 1) % textures.length;
        panel.material.map = textures[modeIndex];
      }
    }));
  }
  // A complementary botanical artwork above the opposite entrance frieze.
  // The branching pattern is generated once, with no frame-time work.
  const botanicalTexture = canvasTexture(768, 128, (ctx, w, h) => {
    ctx.fillStyle = '#182b38';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#8ab8c1';
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.strokeStyle = '#9ab58a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(28, 64);
    ctx.lineTo(w - 28, 64);
    ctx.stroke();
    for (let i = 0; i < 13; i++) {
      const px = 48 + i * 56;
      const side = i % 2 === 0 ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(px, 64);
      ctx.quadraticCurveTo(px + 12, 64 + side * 28, px + 36, 64 + side * 32);
      ctx.stroke();
      ctx.fillStyle = '#b6c99d';
      ctx.beginPath();
      ctx.ellipse(px + 30, 64 + side * 26, 13, 5, side * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  const botanicalPanel = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.4),
    new THREE.MeshBasicMaterial({ map: botanicalTexture }));
  botanicalPanel.position.set(x - 3.8, 2.72, z + 5.82);
  botanicalPanel.rotation.y = Math.PI;
  group.add(botanicalPanel);
  // A welcome inscription above the botanical frieze, clear of the portal.
  const welcomeTexture = canvasTexture(768, 128, (ctx, w, h) => {
    ctx.fillStyle = '#182b38';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#8ab8c1';
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = '#d5e9e9';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 48px sans-serif';
    ctx.fillText('GALLERY A  /  WELCOME', w / 2, h / 2);
  });
  const welcome = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.4),
    new THREE.MeshBasicMaterial({ map: welcomeTexture }));
  welcome.position.set(x + 3.8, 2.72, z + 5.82);
  welcome.rotation.y = Math.PI;
  group.add(welcome);
  // A gallery directory above each doorway identifies the destination on both sides.
  // The map uses the same room grid as the physical layout.
  const directoryGeometry = new THREE.PlaneGeometry(1.55, 0.42);
  const directoryMaterials = new Map();
  const directory = (id, from, dx, dz, yaw) => {
    const key = `${from}-${id}`;
    if (!directoryMaterials.has(key)) {
      const texture = canvasTexture(620, 168, (ctx, w, h) => {
        ctx.fillStyle = '#172932';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#d5e9e9';
        ctx.font = 'bold 76px sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText(id, 28, h / 2);
        ctx.font = '26px sans-serif';
        ctx.fillText('TO GALLERY', 105, 65);
        ctx.font = '20px sans-serif';
        ctx.fillText('FROM ' + from, 105, 105);
        ctx.fillStyle = '#a9e2c0';
        ctx.font = 'bold 18px sans-serif';
        ctx.fillText('GARDEN EXIT VIA A', 105, 132, 205);
        ctx.fillStyle = '#d9b9f2';
        ctx.font = 'bold 16px sans-serif';
        ctx.fillText('WEST WING VIA B', 105, 153, 205);
        ctx.fillStyle = '#d5e9e9';
        ctx.font = 'bold 20px sans-serif';
        ctx.fillText('N ↑', 320, 24);
        // Explain the map colours directly on every doorway sign.
        ctx.font = '16px sans-serif';
        for (const [label, color, py] of [
          ['HERE', '#8ab8c1', 65],
          ['TO', '#eac77b', 105],
          ['EXIT', '#a9e2c0', 132],
          ['WEST', '#d9b9f2', 153]
        ]) {
          ctx.fillStyle = color;
          ctx.fillRect(320, py - 8, 14, 16);
          ctx.fillStyle = '#d5e9e9';
          ctx.fillText(label, 340, py);
        }
        // Draw the actual gallery links in the gaps between cells so the
        // directory reads as a connected floor plan, not isolated tiles.
        ctx.fillStyle = '#b4c7c9';
        for (const room of Object.values(ROOMS)) {
          const px = 390 + (room.x / ROOM_SIZE) * 76;
          const py = 12 + (3 + room.z / ROOM_SIZE) * 37;
          if (room.x < ROOM_SIZE * 2) ctx.fillRect(px + 68, py + 13, 8, 5);
          if (room.z < 0) ctx.fillRect(px + 31, py + 31, 6, 6);
        }
        for (const [roomId, room] of Object.entries(ROOMS)) {
          const px = 390 + (room.x / ROOM_SIZE) * 76;
          const py = 12 + (3 + room.z / ROOM_SIZE) * 37;
          ctx.fillStyle = roomId === id ? '#eac77b' : roomId === from ? '#8ab8c1' : '#526a72';
          ctx.fillRect(px, py, 68, 31);
          ctx.fillStyle = roomId === id || roomId === from ? '#172932' : '#f0f7f7';
          ctx.font = 'bold 22px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(roomId, px + 34, py + 16);
          ctx.textAlign = 'left';
          if (roomId === 'B') {
            ctx.fillStyle = '#d9b9f2';
            ctx.beginPath();
            ctx.moveTo(px + 5, py + 15);
            ctx.lineTo(px + 17, py + 7);
            ctx.lineTo(px + 17, py + 23);
            ctx.closePath();
            ctx.fill();
          }
          if (roomId === 'A') {
            ctx.fillStyle = '#a9e2c0';
            ctx.fillRect(px + 49, py + 8, 12, 15);
            // The garden portal lies south of gallery A.
            ctx.fillRect(px + 52, py + 31, 6, 10);
            ctx.fillStyle = '#172932';
            ctx.fillRect(px + 52, py + 11, 6, 12);
          }
        }
      });
      directoryMaterials.set(key, new THREE.MeshBasicMaterial({ map: texture }));
    }
    const sign = new THREE.Mesh(directoryGeometry, directoryMaterials.get(key));
    sign.position.set(x + dx, 2.76, z + dz);
    sign.rotation.y = yaw;
    group.add(sign);
    plaques.push(sign);
  };
  // The campus entrance is not part of the twelve-room grid. Label both
  // faces explicitly rather than pretending it is another gallery cell.
  const wingSign = (heading, detail, dx, yaw) => {
    const texture = canvasTexture(620, 168, (ctx, w, h) => {
      ctx.fillStyle = '#172932';
      ctx.fillRect(0, 0, w, h);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#eac77b';
      ctx.font = 'bold 48px sans-serif';
      ctx.fillText(heading, w / 2, 58);
      ctx.fillStyle = '#d5e9e9';
      ctx.font = '28px sans-serif';
      ctx.fillText(detail, w / 2, 116, w - 40);
    });
    const sign = new THREE.Mesh(directoryGeometry, new THREE.MeshBasicMaterial({ map: texture }));
    sign.position.set(x + dx, 2.76, z - 12);
    sign.rotation.y = yaw;
    group.add(sign);
    plaques.push(sign);
  };
  wingSign('WEST WING', 'CASINO / NETWORK LAB / MOB ARENA ↓', -5.90, Math.PI / 2);
  wingSign('GALLERY B', 'GALLERIES A–L / GARDEN EXIT VIA A', -6.20, -Math.PI / 2);
  const SIGN_OFFSET = 0.15; // 梁の表面の近く。正確な位置は mountPlaques が決める
  const DOORWAY_X = [6, 18];
  for (let row = 0; row < 4; row++) {
    const openingZ = -12 * row + (row < 2 ? 3.8 : 0);
    directory('EFGH'[row], 'ABCD'[row], DOORWAY_X[0] - SIGN_OFFSET, openingZ, -Math.PI / 2);
    directory('ABCD'[row], 'EFGH'[row], DOORWAY_X[0] + SIGN_OFFSET, openingZ, Math.PI / 2);
    directory('IJKL'[row], 'EFGH'[row], DOORWAY_X[1] - SIGN_OFFSET, openingZ, -Math.PI / 2);
    directory('EFGH'[row], 'IJKL'[row], DOORWAY_X[1] + SIGN_OFFSET, openingZ, Math.PI / 2);
  }
  for (let row = 0; row < 3; row++) {
    const boundaryZ = -6 - row * 12;
    for (const [centerX, ids] of [[0, 'ABCD'], [12, 'EFGH'], [24, 'IJKL']]) {
      directory(ids[row + 1], ids[row], centerX, boundaryZ + SIGN_OFFSET, 0);
      directory(ids[row], ids[row + 1], centerX, boundaryZ - SIGN_OFFSET, Math.PI);
    }
  }
}
