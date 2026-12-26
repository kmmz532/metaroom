import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
import * as THREE from 'three';
import { createShojiMaterials } from '../../../extrapack/src/rooms/which-shoji/materials.js';
import { createGardenMaterials, masonryMaterial } from '../garden/materials.js';
import { createKit, lamp, shrub, flowerBed } from '../garden/kit.js';
import { sofa } from '../garden/furniture.js';
import { createCasinoAnimations, createCasinoDealer } from './casino-animation.js';
import { createHotelChandelier } from '../../../extrapack/src/rooms/shared/chandelier.js';
import { CASINO_UPPER_FLOOR_Y, CASINO_STAIR_RISE, CASINO_STAIR_TREAD, CASINO_STAIR_WIDTH, CASINO_STAIR_START_Z, CASINO_STAIR_STEPS, createCasinoCollisionBoxes, createCasinoVerticalSupports, liftCasinoCollider, slotStopRotation, tryStartCasinoSlotSpin } from './casino-layout.js';

const smooth = (value, from, to) => THREE.MathUtils.smoothstep(value, from, to);

export function installCasino({ x, z, group, box, material, canvasTexture, exhibit, hooks, seats = [], colliders = [], host, localPlayer, nameplate }) {
  const casinoAnimations = createCasinoAnimations({
    register: (id, definition) => host?.registries.register('avatar-action', id, definition),
    player: localPlayer
  });
  const dealer = createCasinoDealer(group, { x, z });
  const gold = material(0xc99a43), paleGold = material(0xf2d58a);
  const dark = material(0x151522), burgundy = material(0x681d36);
  const felt = material(0x075b46), cream = material(0xf4e4c5);
  const neon = new THREE.MeshStandardMaterial({
    color: 0xffd58a, emissive: 0xffa52e, emissiveIntensity: 1.5, roughness: 0.3
  });
  const rubyGlow = new THREE.MeshStandardMaterial({
    color: 0xff416d, emissive: 0xb90d42, emissiveIntensity: 1.2
  });
  const addMesh = (geometry, mat, dx, y, dz, ry = 0) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(x + dx, y, z + dz);
    mesh.rotation.y = ry;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const light = (dx, y, dz, w, h, d, mat = neon) => box(dx, y, dz, w, h, d, mat);
  const torus = (dx, y, dz, radius, tube, mat, rx = Math.PI / 2) => {
    const mesh = addMesh(new THREE.TorusGeometry(radius, tube, 10, 64), mat, dx, y, dz);
    mesh.rotation.x = rx;
    return mesh;
  };

  // Architectural shell and the dramatic red-carpet entrance.
  box(-18, -0.1, -18, 22, 0.2, 18, dark);
  // Walkable VIP mezzanine above the north side; the gaming floor remains an open atrium.
  box(-18, CASINO_UPPER_FLOOR_Y - 0.08, -22.8, 21.7, 0.16, 7.3, dark);
  // A continuous west wall keeps Golden Hall independent from the network building.
  box(-29, 1.9, -18, 0.3, 3.8, 18, burgundy);
  box(-18, 1.9, -27, 22, 3.8, 0.3, burgundy);
  box(-18, 1.9, -9, 22, 3.8, 0.3, burgundy);
  // A five-metre main entrance faces the new west-wing promenade.
  box(-7, 1.9, -23.75, 0.3, 3.8, 6.5, burgundy);
  box(-7, 1.9, -12.25, 0.3, 3.8, 6.5, burgundy);
  box(-18, 0.015, -18, 5.2, 0.035, 15, burgundy);
  box(-18, 0.04, -18, 4.5, 0.035, 14.2, gold);
  box(-18, 0.065, -18, 4.15, 0.035, 13.8, burgundy);
  box(-6.8, 0.02, -18, 2.4, 0.08, 3.5, gold);

  // Painted finishes: an art-deco diamond floor with a medallion under the
  // chandelier, and damask wall panels behind the pilasters, so the hall
  // reads as patterned surfaces rather than flat colour slabs.
  const floorArt = addMesh(new THREE.PlaneGeometry(21.6, 17.6),
    new THREE.MeshStandardMaterial({
      roughness: 0.85,
      map: canvasTexture(1024, 832, (ctx, w, h) => {
        const gradient = ctx.createRadialGradient(w / 2, h / 2, 60, w / 2, h / 2, w * 0.72);
        gradient.addColorStop(0, '#3a2438');
        gradient.addColorStop(0.55, '#241a30');
        gradient.addColorStop(1, '#14121f');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
        const tile = 64;
        for (let ty = 0; ty < h / tile; ty++) {
          for (let tx = 0; tx < w / tile; tx++) {
            const cx = tx * tile + tile / 2, cy = ty * tile + tile / 2;
            ctx.fillStyle = (tx + ty) % 2 ? 'rgba(104,29,54,0.35)' : 'rgba(23,60,53,0.30)';
            ctx.beginPath();
            ctx.moveTo(cx, cy - tile / 2);
            ctx.lineTo(cx + tile / 2, cy);
            ctx.lineTo(cx, cy + tile / 2);
            ctx.lineTo(cx - tile / 2, cy);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = 'rgba(214,173,101,0.35)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.fillStyle = 'rgba(242,213,138,0.5)';
            ctx.beginPath();
            ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        for (const [radius, width, color] of [
          [150, 7, 'rgba(214,173,101,0.85)'], [128, 3, 'rgba(255,65,109,0.7)'],
          [96, 5, 'rgba(214,173,101,0.8)'], [52, 3, 'rgba(242,213,138,0.9)']
        ]) {
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.arc(w / 2, h / 2, radius, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(242,213,138,0.9)';
        ctx.font = 'bold 54px Georgia';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('★', w / 2, h / 2 + 2);
      })
    }), -18, 0.006, -18);
  floorArt.rotation.x = -Math.PI / 2;
  const damask = canvasTexture(512, 256, (ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, '#7a2440');
    gradient.addColorStop(0.5, '#681d36');
    gradient.addColorStop(1, '#4a1428');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(214,173,101,0.4)';
    ctx.lineWidth = 2;
    for (let i = -4; i < 12; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 64, 0);
      ctx.lineTo(i * 64 + h, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i * 64 + h, 0);
      ctx.lineTo(i * 64, h);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(242,213,138,0.55)';
    for (let ty = 0; ty < 4; ty++) {
      for (let tx = 0; tx < 8; tx++) {
        ctx.save();
        ctx.translate(tx * 64 + 32, ty * 64 + 32);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-6, -6, 12, 12);
        ctx.restore();
      }
    }
  });
  damask.wrapS = damask.wrapT = THREE.RepeatWrapping;
  const wallPanel = (width, dx, dz, ry) => {
    const panel = addMesh(new THREE.PlaneGeometry(width, 3.3),
      new THREE.MeshStandardMaterial({ map: damask, roughness: 0.9 }), dx, 1.9, dz, ry);
    return panel;
  };
  wallPanel(17.6, -28.83, -18, Math.PI / 2);
  wallPanel(21.6, -18, -26.83, 0);
  wallPanel(21.6, -18, -9.17, Math.PI);

  // Art-deco wall pilasters, crown moulding and ceiling coffers.
  for (const dz of [-25.7, -22, -18, -14, -10.3]) {
    box(-28.78, 1.85, dz, 0.12, 3.45, 0.22, paleGold);
    box(-28.68, 0.28, dz, 0.28, 0.18, 0.5, gold);
  }
  // Keep the eastern pilasters off the entrance opening; the last two mark its jambs.
  for (const dz of [-25.7, -20.5, -15.5, -10.3]) {
    box(-7.22, 1.85, dz, 0.12, 3.45, 0.22, paleGold);
    box(-7.32, 0.28, dz, 0.28, 0.18, 0.5, gold);
  }
  for (const dz of [-26.65, -9.35]) {
    box(-18, 3.55, dz, 21, 0.16, 0.22, gold);
    box(-18, 3.35, dz, 20.5, 0.07, 0.1, neon);
  }
  for (const dx of [-26, -10]) {
    box(dx, 3.52, -18, 0.18, 0.14, 16, gold);
  }

  // Keep the north wall quiet; the entrance identity belongs at the actual
  // promenade-facing doorway, not on a second oversized marquee.


  // Reuse the exact six-arm brass-and-glass chandelier from the hotel lobby.
  createHotelChandelier(group, {
    x: x - 18, y: 3.0, z: z - 18, ceiling: 3.82, scale: 1.55,
    metalMaterial: paleGold, shadeMaterial: neon
  });

  // Two-storey Golden Hall exterior. The upper level is a visual shell for now:
  // this sample still uses a shared 2.8 m camera ceiling across all rooms.
  const upperBurgundy = material(0x421a30);
  const upperGlass = new THREE.MeshStandardMaterial({
    color: 0x526b79, emissive: 0x1c3447, emissiveIntensity: 0.45,
    metalness: 0.24, roughness: 0.22
  });
  box(-18, 5.12, -27, 22, 2.25, 0.3, upperBurgundy);
  box(-18, 5.12, -9, 22, 2.25, 0.3, upperBurgundy);
  box(-29, 5.12, -18, 0.3, 2.25, 18, upperBurgundy);
  box(-7, 5.12, -18, 0.3, 2.25, 18, upperBurgundy);
  const frontWindow = (cx, wallZ, outside) => {
    const faceZ = wallZ + outside * 0.18;
    box(cx, 5.14, faceZ, 2.75, 1.28, 0.055, upperGlass);
    for (const side of [-1, 1]) {
      box(cx + side * 1.42, 5.14, faceZ + outside * 0.045, 0.11, 1.48, 0.10, paleGold);
      box(cx, 5.14 + side * 0.69, faceZ + outside * 0.045, 2.95, 0.10, 0.10, paleGold);
    }
    box(cx, 5.14, faceZ + outside * 0.05, 0.045, 1.28, 0.10, gold);
  };
  const sideWindow = (cz, wallX, outside) => {
    const faceX = wallX + outside * 0.18;
    box(faceX, 5.14, cz, 0.055, 1.28, 2.75, upperGlass);
    for (const side of [-1, 1]) {
      box(faceX + outside * 0.045, 5.14, cz + side * 1.42, 0.10, 1.48, 0.11, paleGold);
      box(faceX + outside * 0.045, 5.14 + side * 0.69, cz, 0.10, 0.10, 2.95, paleGold);
    }
    box(faceX + outside * 0.05, 5.14, cz, 0.10, 1.28, 0.045, gold);
  };
  for (const cx of [-25, -18, -11]) {
    frontWindow(cx, -27, -1);
    frontWindow(cx, -9, 1);
  }
  for (const cz of [-24, -18, -12]) {
    sideWindow(cz, -29, -1);
    sideWindow(cz, -7, 1);
  }
  // Roof cornice and an entrance porte-cochere give the exterior a hotel scale.
  box(-18, 6.30, -18, 22.8, 0.24, 18.8, gold);
  box(-18, 6.44, -18, 22.35, 0.08, 18.35, dark);
  box(-6.45, 3.40, -18, 1.25, 0.18, 5.55, gold);
  box(-6.45, 3.51, -18, 1.16, 0.055, 5.42, dark);
  for (const dz of [-20.55, -15.45]) {
    box(-6.45, 1.86, dz, 0.24, 3.72, 0.24, paleGold);
    box(-6.45, 0.18, dz, 0.46, 0.28, 0.46, gold);
  }
  const entrySignCanvas = document.createElement('canvas');
  entrySignCanvas.width = 512; entrySignCanvas.height = 128;
  const entryCtx = entrySignCanvas.getContext('2d', { willReadFrequently: true });
  entryCtx.clearRect(0, 0, 512, 128);
  entryCtx.textAlign = 'center';
  entryCtx.textBaseline = 'middle';
  entryCtx.fillStyle = '#f1dfb9';
  entryCtx.font = 'bold 64px Georgia';
  entryCtx.fillText('黄金ホール', 256, 64);
  const entrySignTexture = staticCanvasTexture(entrySignCanvas);
  entrySignTexture.colorSpace = THREE.SRGBColorSpace;
  addMesh(new THREE.PlaneGeometry(3.25, 0.82),
    new THREE.MeshBasicMaterial({ map: entrySignTexture, transparent: true, side: THREE.DoubleSide }), -7.17, 3.02, -18, Math.PI / 2);


  let chips = 100;
  let jackpot = 300;
  let slotBet = 10;
  let freeSpins = 0;
  let tableBet = 10;
  let bigWinTimer = 0;
  let boardMesh;
  let lastResult = '—';
  const updateBoard = () => {
    const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 320;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    const g = c.createLinearGradient(0, 0, 1024, 320);
    g.addColorStop(0, '#11131e'); g.addColorStop(0.5, '#272035'); g.addColorStop(1, '#11131e');
    c.fillStyle = g; c.fillRect(0, 0, 1024, 320);
    c.strokeStyle = '#d6ad65'; c.lineWidth = 9; c.strokeRect(16, 16, 992, 288);
    c.textAlign = 'center'; c.fillStyle = '#f1dfb9'; c.font = 'bold 76px Georgia';
    c.fillText('黄金ホール', 512, 98);
    c.fillStyle = '#ffd166'; c.font = 'bold 42px sans-serif';
    c.fillText('ジャックポット ' + jackpot + '枚', 512, 162);
    c.fillStyle = '#fff4d8'; c.font = 'bold 40px sans-serif';
    c.fillText('チップ ' + chips + '枚' + (lastResult !== '—' ? '　' + lastResult : ''), 512, 220);
    const rank = chips >= 1000 ? ['VIP', null]
      : chips >= 500 ? ['ゴールド', 1000]
        : chips >= 200 ? ['シルバー', 500] : ['ブロンズ', 200];
    c.fillStyle = '#9ee2dc'; c.font = 'bold 34px sans-serif';
    c.fillText('会員ランク ' + rank[0] +
      (rank[1] ? '（あと' + (rank[1] - chips) + '枚で昇格）' : ' ★最高位'), 512, 278);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    if (boardMesh) {
      boardMesh.material.map?.dispose(); boardMesh.material.map = texture; boardMesh.material.needsUpdate = true;
    } else {
      boardMesh = addMesh(new THREE.PlaneGeometry(8.8, 1.72),
        new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }), -18, 2.90, -26.39);
    }
  };
  updateBoard();

  // Distinct floor zones quietly organise the gaming floor.
  // Thin inlays define circulation without creating raised trip hazards.
  for (const [dx, dz, width, depth] of [
    [-25, -24.8, 2.35, 1.92],
    [-18, -17.5, 6.75, 4.25],
    [-11, -17.5, 5.95, 3.95]
  ]) {
    box(dx, 0.012, dz - depth / 2, width, 0.018, 0.045, gold);
    box(dx, 0.012, dz + depth / 2, width, 0.018, 0.045, gold);
    box(dx - width / 2, 0.012, dz, 0.045, 0.018, depth, gold);
    box(dx + width / 2, 0.012, dz, 0.045, 0.018, depth, gold);
  }
  // Slot row plinths visually anchor the machines and conceal no walkable space.
  for (let i = 0; i < 4; i++) {
    const dx = -25 + i * 4.5;
    box(dx, 0.075, -24.8, 2.08, 0.12, 1.38, burgundy);
    box(dx, 0.145, -24.8, 1.98, 0.025, 1.28, gold);
  }

  // Floor finishes distinguish the gaming tables while staying perfectly flush
  // with the circulation route (these are visual surfaces, not collision slabs).
  const rouletteRug = addMesh(new THREE.PlaneGeometry(5.8, 3.9),
    new THREE.MeshStandardMaterial({ color: 0x173c35, roughness: 0.94 }), -18, 0.022, -17.5);
  rouletteRug.rotation.x = -Math.PI / 2;
  const blackjackRug = addMesh(new THREE.PlaneGeometry(5.4, 3.7),
    new THREE.MeshStandardMaterial({ color: 0x34202c, roughness: 0.96 }), -11, 0.021, -17.5);
  blackjackRug.rotation.x = -Math.PI / 2;

  // A narrow carpet runner links the entrance to the cashier without crossing
  // the table approach lanes. Its brass border is flush with the floor.
  const entryRunner = addMesh(new THREE.PlaneGeometry(5.0, 1.65),
    new THREE.MeshStandardMaterial({ color: 0x581c34, roughness: 0.98 }), -10.05, 0.024, -21.4);
  entryRunner.rotation.x = -Math.PI / 2;
  for (const side of [-1, 1]) {
    box(-10.05, 0.03, -21.4 + side * 0.82, 5.0, 0.018, 0.035, paleGold);
  }
  for (const side of [-1, 1]) {
    box(-10.05 + side * 2.48, 0.03, -21.4, 0.035, 0.018, 1.65, paleGold);
  }

  // Decorative chip stacks beside each table.
  const makeChipStack = (dx, dz, count, mat) => {
    for (let i = 0; i < count; i++) {
      const chip = addMesh(new THREE.CylinderGeometry(0.19, 0.19, 0.07, 24), mat, dx, 0.24 + i * 0.075, dz);
      chip.rotation.z = (i % 2) * 0.025;
      torus(dx, 0.24 + i * 0.075 + 0.036, dz, 0.145, 0.012, cream);
    }
  };
  makeChipStack(-21.1, -15.4, 5, rubyGlow);
  makeChipStack(-14.7, -15.4, 4, neon);
  makeChipStack(-13.1, -19.5, 6, felt);

  // Four slot cabinets with three independent vertical drums. Each drum
  // carries seven symbols around its circumference, like a real vertical reel.
  const slotReels = [];
  const symbols = ['7', '★', '♦', '♠', '♥', '♣', '◆'];
  const symbolColors = ['#c8102e', '#e8a00c', '#a51f3c', '#20202a', '#d6336c', '#1d6f4e', '#5b3a8e'];
  const slotThemes = [
    { name: '黄金', deep: '#3a2a10', bright: '#c99a43', glow: 0xffd166 },
    { name: '翡翠', deep: '#0c2e24', bright: '#1d9a72', glow: 0x5eead4 },
    { name: '紅玉', deep: '#380f22', bright: '#c22a52', glow: 0xff6b9d },
    { name: '蒼玉', deep: '#101c3a', bright: '#3a6fd8', glow: 0x7dd3fc }
  ];
  const bulbMaterials = [0, 1].map(phase => new THREE.MeshStandardMaterial({
    color: 0xfff2c4, emissive: 0xffb52e, emissiveIntensity: phase ? 0.4 : 1.8, roughness: 0.3
  }));
  for (let i = 0; i < 4; i++) {
    const dx = -25 + i * 4.5;
    const theme = slotThemes[i];
    box(dx, 1.12, -24.8, 1.85, 2.25, 1.15, dark);
    // Painted cabinet front: theme gradient, machine name and payout table.
    addMesh(new THREE.PlaneGeometry(1.7, 2.1),
      new THREE.MeshBasicMaterial({
        map: canvasTexture(256, 320, (ctx, w, h) => {
          const gradient = ctx.createLinearGradient(0, 0, 0, h);
          gradient.addColorStop(0, theme.bright);
          gradient.addColorStop(0.35, theme.deep);
          gradient.addColorStop(1, '#0d0d16');
          ctx.fillStyle = gradient;
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#f2d58a';
          ctx.lineWidth = 5;
          ctx.strokeRect(8, 8, w - 16, h - 16);
          ctx.textAlign = 'center';
          ctx.fillStyle = '#fff4d8';
          // 盤面の上半分はリール、下端は受け皿に隠れるため、文字はその間へ収める
          ctx.font = 'bold 24px Georgia';
          ctx.fillText(theme.name + ' ' + (i + 1) + '号機', w / 2, 204);
          ctx.font = 'bold 20px sans-serif';
          ctx.fillStyle = '#ffd166';
          ctx.fillText('777 ジャックポット', w / 2, 225);
          ctx.fillStyle = '#f1dfb9';
          ctx.font = '18px sans-serif';
          ctx.fillText('3つ揃い 120 ・ ペア 20', w / 2, 245);
        })
      }), dx, 1.12, -24.215);
    // Chasing marquee bulbs around the reel window.
    for (let bulb = 0; bulb < 14; bulb++) {
      const along = bulb / 13;
      const bx = dx - 0.78 + along * 1.56;
      addMesh(new THREE.SphereGeometry(0.035, 8, 6), bulbMaterials[bulb % 2], bx, 2.16, -24.16);
      addMesh(new THREE.SphereGeometry(0.035, 8, 6), bulbMaterials[(bulb + 1) % 2], bx, 1.0, -24.16);
    }
    box(dx, 2.22, -24.12, 1.52, 0.1, 0.14, gold);
    box(dx, 1.58, -24.13, 1.48, 1.0, 0.1, gold);
    box(dx, 1.58, -24.055, 1.32, 0.84, 0.06, felt);
    const reelHousing = new THREE.Group();
    reelHousing.position.set(x + dx, 1.58, z - 24.31);
    group.add(reelHousing);
    const reels = [];
    for (let columnIndex = 0; columnIndex < 3; columnIndex++) {
      const reel = new THREE.Group();
      reel.position.x = (columnIndex - 1) * 0.42;
      reelHousing.add(reel);
      for (let symbolIndex = 0; symbolIndex < symbols.length; symbolIndex++) {
        const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 128;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const faceGradient = ctx.createLinearGradient(0, 0, 0, 128);
        faceGradient.addColorStop(0, '#fffaf0');
        faceGradient.addColorStop(0.5, '#f8edcf');
        faceGradient.addColorStop(1, '#e8d5a8');
        ctx.fillStyle = faceGradient; ctx.fillRect(0, 0, 128, 128);
        ctx.strokeStyle = 'rgba(139,23,59,0.35)'; ctx.lineWidth = 4;
        ctx.strokeRect(3, 3, 122, 122);
        ctx.fillStyle = symbolColors[symbolIndex]; ctx.font = 'bold 88px Georgia';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(symbols[symbolIndex], 64, 66);
        const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
        const face = new THREE.Mesh(new THREE.PlaneGeometry(0.39, 0.305),
          new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }));
        const angle = symbolIndex * Math.PI * 2 / symbols.length;
        face.position.set(0, Math.sin(angle) * 0.34, Math.cos(angle) * 0.34);
        face.rotation.x = -angle;
        reel.add(face);
      }
      reels.push(reel);
    }
    const crown = addMesh(new THREE.OctahedronGeometry(0.23, 0), neon, dx, 2.68, -24.15);
    const leverPivot = new THREE.Group();
    leverPivot.position.set(x + dx + 0.82, 1.68, z - 24.28);
    group.add(leverPivot);
    const leverShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.42, 10), paleGold);
    leverShaft.position.y = -0.17;
    leverPivot.add(leverShaft);
    const leverKnob = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), rubyGlow);
    leverKnob.position.y = -0.39;
    leverPivot.add(leverKnob);
    box(dx, 0.35, -24.02, 1.4, 0.36, 0.6, gold);
    light(dx, 0.56, -23.7, 0.7, 0.04, 0.05, rubyGlow);
    slotReels.push({ reelHousing, reels, crown, leverPivot, leverKnob, leverPull: 0,
      phase: i * 0.7, spinning: 0, spinElapsed: 0, spinTargets: [], reelDelays: [0, 0.25, 0.5],
      reach: false, winFlash: 0, dx, index: i });
    exhibit('ai-casino-slot-' + i, () => ({
      target: { x: x + dx, z: z - 23.30 }, reach: 1.5,
      name: theme.name + 'スロット ' + (i + 1) + '号機',
      verb: freeSpins > 0 ? 'FREE回転 ・ 残り' + freeSpins + '回' : '回す ・ ' + slotBet + '枚',
      run: () => {
        const slot = slotReels[i];
        const cost = freeSpins > 0 ? 0 : slotBet;
        if (chips < cost) { updateBoard(); return; }
        if (!tryStartCasinoSlotSpin(slot, 3.1)) {
                    updateBoard();
          return;
        }
        if (cost === 0) freeSpins--;
        chips -= cost;
        jackpot += cost / 5;
        const roll = Array.from({ length: 3 }, () => Math.floor(Math.random() * 7));
        const isJackpot = roll.every(v => v === 0);
        const scale = slotBet / 10;
        const pairSymbol = roll[0] === roll[1] ? roll[0]
          : roll[1] === roll[2] ? roll[1] : roll[0] === roll[2] ? roll[0] : -1;
        const themeBonus = pairSymbol === i && !roll.every(v => v === roll[0]);
        const payout = isJackpot ? jackpot
          : roll.every(v => v === roll[0]) ? 120 * scale
            : pairSymbol >= 0 ? (themeBonus ? 40 : 20) * scale
              : roll.includes(0) ? 5 * scale : 0;
        if (isJackpot) jackpot = 300;
        chips += payout;
        // A reach: the first two reels match, so the third teases longer.
        slot.reach = roll[0] === roll[1] && roll[2] !== roll[0];
        slot.reelDelays = [0, 0.25, slot.reach ? 1.35 : 0.5];
        slot.winFlash = payout > 0 ? 1.6 : 0;
        if (payout >= 100) bigWinTimer = 2.6;
        const shown = roll.map(v => symbols[v]).join(' ');
        // Three stars award a round of free spins on any machine.
        if (roll.every(v => v === 1)) freeSpins += 5;
        lastResult = isJackpot ? shown + ' ジャックポット！ +' + payout
          : roll.every(v => v === 1) ? shown + ' FREE回転 +5回！'
            : payout > 0 ? shown + ' +' + payout + (themeBonus ? ' テーマボーナス' : '') : shown;
        slot.spinTargets = roll.map((symbolIndex, reelIndex) => ({
          from: slot.reels[reelIndex].rotation.x,
          to: slotStopRotation(symbolIndex, slot.reels[reelIndex].rotation.x, 3 + reelIndex, symbols.length)
        }));
        slot.leverPivot.updateMatrixWorld(true);
        const leverTarget = slot.leverKnob.getWorldPosition(new THREE.Vector3());
        casinoAnimations.play('slotPull', {
          duration: 1.15, releaseAt: 0.7, lean: 8,
          face: { x: leverTarget.x, z: leverTarget.z },
          path: [
            [0, [leverTarget.x - 0.08, leverTarget.y + 0.26, leverTarget.z + 0.18]],
            [0.25, leverTarget.toArray()],
            [0.62, [leverTarget.x, leverTarget.y - 0.30, leverTarget.z + 0.02]],
            [1, [leverTarget.x - 0.06, leverTarget.y + 0.22, leverTarget.z + 0.18]]
          ]
        });
        slot.leverPull = 0.62;
        updateBoard();
      }
    }));
  }

  exhibit('ai-casino-slot-bet', () => ({
    target: { x: x - 18.25, z: z - 23.30 }, reach: 1.6,
    name: 'スロットのベット',
    verb: 'ベット変更 ・ 現在 ' + slotBet + '枚',
    run: () => {
      slotBet = slotBet === 10 ? 30 : slotBet === 30 ? 50 : 10;
      lastResult = 'ベット ' + slotBet + '枚';
      updateBoard();
    }
  }));

  // Oval roulette table with numbered pockets, a moving ball and a clear bet rule.
  box(-18, 0.82, -17.5, 5.0, 0.38, 3.25, gold);
  box(-18, 1.035, -17.5, 4.7, 0.12, 2.9, felt);
  const rouletteFelt = addMesh(new THREE.PlaneGeometry(4.6, 2.8),
    new THREE.MeshStandardMaterial({
      roughness: 0.95,
      map: canvasTexture(512, 320, (ctx, w, h) => {
        const gradient = ctx.createRadialGradient(w / 2, h / 2, 30, w / 2, h / 2, w * 0.65);
        gradient.addColorStop(0, '#0d7a58');
        gradient.addColorStop(1, '#053d2c');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(244,228,197,0.75)';
        ctx.lineWidth = 2;
        for (let row = 0; row < 3; row++) {
          for (let col = 0; col < 12; col++) {
            const cx = 70 + col * 34, cy = 52 + row * 52;
            ctx.strokeRect(cx - 15, cy - 22, 30, 44);
            ctx.fillStyle = (col * 3 + row) % 2 ? '#a51f3c' : '#20202a';
            ctx.beginPath();
            ctx.arc(cx, cy, 12, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.fillStyle = '#f4e4c5';
        ctx.font = 'bold 30px Georgia';
        ctx.textAlign = 'center';
        ctx.fillText('EVEN ・ 偶数', w / 2, h - 34);
      })
    }), -18, 1.098, -17.5);
  rouletteFelt.rotation.x = -Math.PI / 2;
  const rouletteWheel = addMesh(new THREE.CylinderGeometry(1.08, 1.08, 0.16, 48), dark, -18, 1.18, -17.5);
  const rouletteRing = torus(-18, 1.275, -17.5, 0.95, 0.12, gold);
  const pocketColors = [rubyGlow, dark, felt];
  for (let i = 0; i < 37; i++) {
    const a = i / 37 * Math.PI * 2;
    const pocket = addMesh(new THREE.BoxGeometry(0.13, 0.035, 0.22), pocketColors[i === 0 ? 2 : i % 2], -18 + Math.cos(a) * 0.83, 1.29, -17.5 + Math.sin(a) * 0.83, -a);
    pocket.userData.number = i;
  }
  const ball = addMesh(new THREE.SphereGeometry(0.09, 12, 10), cream, -18 + 0.85, 1.38, -17.5);
  let rouletteAngle = 0, ballAngle = 0;
  let ballSpin = null;
  const redNumbers = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
  const rouletteBets = [
    { label: '偶数', pay: 2, test: n => n !== 0 && n % 2 === 0 },
    { label: '奇数', pay: 2, test: n => n % 2 === 1 },
    { label: '赤', pay: 2, test: n => redNumbers.has(n) },
    { label: '黒', pay: 2, test: n => n !== 0 && !redNumbers.has(n) },
    { label: '前半 1-18', pay: 2, test: n => n >= 1 && n <= 18 },
    { label: '後半 19-36', pay: 2, test: n => n >= 19 },
    { label: '緑の0', pay: 36, test: n => n === 0 }
  ];
  let rouletteBet = 0;
  const rouletteHistory = [];
  const historyCanvas = document.createElement('canvas');
  historyCanvas.width = 640; historyCanvas.height = 96;
  const historyCtx = historyCanvas.getContext('2d', { willReadFrequently: true });
  const historyTexture = new THREE.CanvasTexture(historyCanvas);
  historyTexture.colorSpace = THREE.SRGBColorSpace;
  const drawRouletteHistory = () => {
    historyCtx.fillStyle = '#172630';
    historyCtx.fillRect(0, 0, 640, 96);
    historyCtx.strokeStyle = '#d6ad65';
    historyCtx.lineWidth = 4;
    historyCtx.strokeRect(4, 4, 632, 88);
    historyCtx.fillStyle = '#f4e4c5';
    historyCtx.font = 'bold 30px sans-serif';
    historyCtx.textAlign = 'left';
    historyCtx.fillText('履歴', 22, 62);
    rouletteHistory.slice(-8).forEach((n, i) => {
      const cx = 130 + i * 62;
      historyCtx.fillStyle = n === 0 ? '#0d7a58' : redNumbers.has(n) ? '#b51f3c' : '#20202a';
      historyCtx.beginPath();
      historyCtx.arc(cx, 48, 26, 0, Math.PI * 2);
      historyCtx.fill();
      historyCtx.strokeStyle = '#f4e4c5';
      historyCtx.lineWidth = 2;
      historyCtx.stroke();
      historyCtx.fillStyle = '#fff8e8';
      historyCtx.font = 'bold 26px sans-serif';
      historyCtx.textAlign = 'center';
      historyCtx.fillText(String(n), cx, 58);
    });
    historyTexture.needsUpdate = true;
  };
  drawRouletteHistory();
  const historyBoard = addMesh(new THREE.PlaneGeometry(2.6, 0.39),
    new THREE.MeshBasicMaterial({ map: historyTexture }), -18, 2.05, -19.75);
  historyBoard.castShadow = false;
  box(-18, 1.62, -19.82, 0.08, 0.55, 0.08, gold);
  const rouletteBetChips = [];
  const addRouletteBetChip = (point) => {
    const from = new THREE.Vector3(x - 17.2, 1.55, z - 15.45);
    const to = point.clone();
    const chip = addMesh(new THREE.CylinderGeometry(0.13, 0.13, 0.045, 20), paleGold,
      from.x - x, from.y, from.z - z);
    chip.rotation.y = Math.random() * Math.PI;
    rouletteBetChips.push({ mesh: chip, from, to, elapsed: 0, duration: 0.52 });
    if (rouletteBetChips.length > 14) {
      const oldest = rouletteBetChips.shift();
      group.remove(oldest.mesh);
      oldest.mesh.geometry.dispose();
    }
  };
  box(-18, 1.16, -15.15, 2.7, 0.08, 0.5, gold);
  exhibit('ai-casino-roulette-bet', () => ({
    target: { x: x - 15.6, z: z - 15.0 }, reach: 1.8,
    name: 'ルーレットの賭け方',
    verb: '賭け方変更 ・ 現在 ' + rouletteBets[rouletteBet].label,
    run: () => {
      rouletteBet = (rouletteBet + 1) % rouletteBets.length;
      lastResult = '賭け方 ' + rouletteBets[rouletteBet].label;
      updateBoard();
    }
  }));
  exhibit('ai-casino-roulette', () => ({
    target: { x: x - 18, z: z - 15.0 }, reach: 2.1, name: 'ルーレット',
    verb: rouletteBets[rouletteBet].label + 'に賭ける ・ ' + tableBet + '枚',
    run: () => {
      if (chips < tableBet) { updateBoard(); return; }
      chips -= tableBet;
      const n = Math.floor(Math.random() * 37);
      const bet = rouletteBets[rouletteBet];
      const win = bet.test(n) ? tableBet * bet.pay : 0;
      chips += win;
      rouletteHistory.push(n);
      drawRouletteHistory();
      lastResult = 'ルーレット ' + n + (win ? ' 的中 +' + win : '');
      const chipTarget = new THREE.Vector3(x - 17.2, 1.18, z - 16.25);
      casinoAnimations.play('rouletteBet', {
        duration: 1.05, releaseAt: 0.58, lean: 9,
        face: { x: chipTarget.x, z: chipTarget.z },
        path: [
          [0, [chipTarget.x - 0.08, chipTarget.y + 0.42, chipTarget.z + 0.62]],
          [0.38, [chipTarget.x, chipTarget.y + 0.10, chipTarget.z + 0.06]],
          [0.68, chipTarget.toArray()],
          [1, [chipTarget.x + 0.08, chipTarget.y + 0.34, chipTarget.z + 0.5]]
        ]
      });
      addRouletteBetChip(chipTarget);
      // The ball spirals in and settles on the pocket that was drawn.
      const pocketAngle = n / 37 * Math.PI * 2;
      const travel = Math.PI * 10 +
        ((pocketAngle - ballAngle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      ballSpin = { from: ballAngle, to: ballAngle + travel, elapsed: 0, duration: 2.6 };
      rouletteAngle += Math.PI * 8;
      updateBoard();
    }
  }));

  // Blackjack table with a proper dealer/player comparison and natural 21 bonus.
  box(-11, 0.82, -17.5, 4.7, 0.38, 3.0, gold);
  box(-11, 1.035, -17.5, 4.3, 0.12, 2.65, felt);
  const blackjackFelt = addMesh(new THREE.PlaneGeometry(4.2, 2.55),
    new THREE.MeshStandardMaterial({
      roughness: 0.95,
      map: canvasTexture(512, 320, (ctx, w, h) => {
        const gradient = ctx.createRadialGradient(w / 2, h * 0.35, 30, w / 2, h / 2, w * 0.65);
        gradient.addColorStop(0, '#0d7a58');
        gradient.addColorStop(1, '#04382a');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(244,228,197,0.8)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(w / 2, -h * 0.55, h * 1.05, 0.35, Math.PI - 0.35);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(w / 2, -h * 0.55, h * 0.88, 0.4, Math.PI - 0.4);
        ctx.stroke();
        ctx.fillStyle = '#f4e4c5';
        ctx.textAlign = 'center';
        ctx.font = 'bold 34px Georgia';
        ctx.fillText('BLACKJACK', w / 2, h * 0.52);
        ctx.font = 'bold 24px Georgia';
        ctx.fillStyle = '#ffd166';
        ctx.fillText('自然21はボーナス', w / 2, h * 0.66);
        for (const cx of [w * 0.28, w * 0.5, w * 0.72]) {
          ctx.strokeStyle = 'rgba(255,209,102,0.85)';
          ctx.beginPath();
          ctx.arc(cx, h * 0.85, 26, 0, Math.PI * 2);
          ctx.stroke();
        }
      })
    }), -11, 1.098, -17.5);
  blackjackFelt.rotation.x = -Math.PI / 2;
  torus(-11, 1.105, -17.5, 1.05, 0.018, paleGold);
  const dealingCards = [];
  const drawCard = (dx, dz, value, suit, index, hand, faceDown = false) => {
    const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 180;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    if (faceDown) {
      const back = c.createLinearGradient(0, 0, 128, 180);
      back.addColorStop(0, '#8b173b'); back.addColorStop(1, '#4a1428');
      c.fillStyle = back; c.fillRect(0, 0, 128, 180);
      c.strokeStyle = '#d6ad65'; c.lineWidth = 5; c.strokeRect(6, 6, 116, 168);
      c.fillStyle = '#f2d58a'; c.font = '52px Georgia';
      c.textAlign = 'center'; c.fillText('★', 64, 112);
    } else {
      c.fillStyle = '#fff8e8'; c.fillRect(0, 0, 128, 180);
      c.strokeStyle = '#b89b67'; c.lineWidth = 5; c.strokeRect(4, 4, 120, 172);
      c.fillStyle = suit === '♥' || suit === '♦' ? '#a51f3c' : '#20202a';
      c.font = 'bold 45px Georgia'; c.fillText(value, 12, 50); c.font = '58px Georgia'; c.fillText(suit, 36, 122);
    }
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
    const target = new THREE.Vector3(x + dx + index * 0.48, 1.13, z + dz);
    const start = new THREE.Vector3(x - 8.16 + (hand === 'player' ? -0.20 : 0.18) + index * 0.07,
      1.66, z - 19.08 - index * 0.055);
    const card = addMesh(new THREE.PlaneGeometry(0.42, 0.62),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
      start.x - x, start.y, start.z - z, -0.08);
    dealingCards.push({ mesh: card, from: start, to: target, elapsed: 0, duration: 0.56 + index * 0.08 });
    return card;
  };
  let handCards = [];
  let blackjack = null;
  const cardValue = n => n === 1 ? 11 : Math.min(n, 10);
  const scoreHand = hand => {
    let total = hand.reduce((sum, n) => sum + cardValue(n), 0);
    let aces = hand.filter(n => n === 1).length;
    while (total > 21 && aces--) total -= 10;
    return total;
  };
  const cardName = n => n === 1 ? 'A' : n === 11 ? 'J' : n === 12 ? 'Q' : n === 13 ? 'K' : String(n);
  const suits = ['♠', '♥', '♦', '♣'];
  const showCard = (hand, index) => {
    const isPlayer = hand === 'player';
    const value = isPlayer ? blackjack.player[index] : blackjack.dealer[index];
    const mesh = drawCard(isPlayer ? -12.1 : -9.9, isPlayer ? -16.25 : -18.1,
      cardName(value), suits[(index + (isPlayer ? 0 : 2)) % 4], index, hand,
      !isPlayer && index === 1 && blackjack.phase === 'player');
    handCards.push(mesh);
    return mesh;
  };
  const settleBlackjack = () => {
    blackjack.phase = 'done';
    // Reveal the hole card, then the dealer draws to 17.
    const hole = handCards[3];
    if (hole) {
      group.remove(hole);
      hole.geometry.dispose(); hole.material.map?.dispose(); hole.material.dispose();
      handCards.splice(3, 1);
    }
    showCard('dealer', 1);
    while (scoreHand(blackjack.dealer) < 17) {
      blackjack.dealer.push(1 + Math.floor(Math.random() * 13));
      showCard('dealer', blackjack.dealer.length - 1);
    }
    const p = scoreHand(blackjack.player), d = scoreHand(blackjack.dealer);
    const natural = blackjack.player.length === 2 && p === 21;
    const stake = blackjack.doubled ? 2 : 1;
    const bet = blackjack.bet ?? 10;
    const payout = p > 21 ? 0
      : natural && d !== 21 ? Math.floor(bet * 2.5)
        : d > 21 || p > d ? bet * 2 * stake : p === d ? bet * stake : 0;
    if (payout >= 100) bigWinTimer = 2.6;
    chips += payout;
    lastResult = 'BJ 自分' + p + ' 対 ' + d + (payout ? ' +' + payout : ' 負け');
    dealer.deal();
    updateBoard();
  };
  exhibit('ai-casino-blackjack', () => ({
    target: { x: x - 11, z: z - 15.0 }, reach: 2.1,
    name: blackjack?.phase === 'player'
      ? 'ブラックジャック（自分 ' + scoreHand(blackjack.player) +
        ' / ディーラー ' + cardValue(blackjack.dealer[0]) + ' ・ ヒント：' +
        (scoreHand(blackjack.player) <= 11 ? 'ヒット'
          : scoreHand(blackjack.player) >= 17 ? 'スタンド'
            : cardValue(blackjack.dealer[0]) >= 7 ? 'ヒット' : 'スタンド') + '）'
      : 'ブラックジャック 21',
    verb: blackjack?.phase === 'player' ? 'ヒット（もう1枚）' : 'カードを配る ・ ' + tableBet + '枚',
    run: () => {
      if (blackjack?.phase === 'player') {
        blackjack.player.push(1 + Math.floor(Math.random() * 13));
        showCard('player', blackjack.player.length - 1);
        dealer.deal();
        if (scoreHand(blackjack.player) >= 21) settleBlackjack();
        else {
          lastResult = 'BJ 自分 ' + scoreHand(blackjack.player);
          updateBoard();
        }
        return;
      }
      if (chips < tableBet) { updateBoard(); return; }
      chips -= tableBet;
      handCards.forEach(card => { group.remove(card); card.geometry.dispose(); card.material.map?.dispose(); card.material.dispose(); });
      handCards = [];
      dealingCards.length = 0;
      const draw = () => 1 + Math.floor(Math.random() * 13);
      blackjack = { player: [draw(), draw()], dealer: [draw(), draw()], phase: 'player', bet: tableBet };
      showCard('player', 0);
      showCard('dealer', 0);
      showCard('player', 1);
      showCard('dealer', 1);
      const receiveTarget = new THREE.Vector3(x - 11.85, 1.16, z - 16.25);
      casinoAnimations.play('blackjackReceive', {
        duration: 1.15, releaseAt: 0.84, lean: 6,
        face: { x: receiveTarget.x, z: receiveTarget.z },
        path: [
          [0, [receiveTarget.x + 0.06, receiveTarget.y + 0.38, receiveTarget.z + 0.54]],
          [0.34, [receiveTarget.x, receiveTarget.y + 0.08, receiveTarget.z + 0.12]],
          [0.64, receiveTarget.toArray()],
          [1, [receiveTarget.x + 0.04, receiveTarget.y + 0.30, receiveTarget.z + 0.48]]
        ]
      });
      dealer.deal();
      if (scoreHand(blackjack.player) === 21) settleBlackjack();
      else {
        lastResult = 'BJ 自分 ' + scoreHand(blackjack.player);
        updateBoard();
      }
    }
  }));
  exhibit('ai-casino-blackjack-stand', () => ({
    target: { x: x - 9.4, z: z - 15.0 }, reach: 1.8,
    name: 'ブラックジャック スタンド',
    verb: blackjack?.phase === 'player' ? 'スタンド（勝負）' : '配ってから使える',
    run: () => {
      if (blackjack?.phase === 'player') settleBlackjack();
      else updateBoard();
    }
  }));

  exhibit('ai-casino-blackjack-double', () => ({
    target: { x: x - 12.6, z: z - 15.0 }, reach: 1.8,
    name: 'ブラックジャック ダブルダウン',
    verb: blackjack?.phase === 'player' && blackjack.player.length === 2
      ? 'ダブルダウン ・ +' + (blackjack.bet ?? 10) + '枚で1枚だけ' : '最初の2枚で使える',
    run: () => {
      if (blackjack?.phase !== 'player' || blackjack.player.length !== 2 ||
          chips < (blackjack.bet ?? 10)) {
        updateBoard();
        return;
      }
      chips -= blackjack.bet ?? 10;
      blackjack.doubled = true;
      blackjack.player.push(1 + Math.floor(Math.random() * 13));
      showCard('player', blackjack.player.length - 1);
      settleBlackjack();
    }
  }));

  exhibit('ai-casino-table-bet', () => ({
    target: { x: x - 20.8, z: z - 15.0 }, reach: 1.8,
    name: 'テーブルのベット',
    verb: 'ベット変更 ・ 現在 ' + tableBet + '枚',
    run: () => {
      tableBet = tableBet === 10 ? 20 : tableBet === 20 ? 50 : 10;
      lastResult = 'テーブルベット ' + tableBet + '枚';
      updateBoard();
    }
  }));

  // A separate greeting spot at the blackjack table lets visitors meet the
  // dealer without starting a hand. The dealer's wave is a real animated rig.
  exhibit('ai-casino-dealer-greeting', () => ({
    target: { x: x - 7.45, z: z - 19.35 },
    reach: 1.45,
    name: '黄金ホールのディーラー',
    verb: 'あいさつする',
    run: () => {
      dealer.greet();
      updateBoard();
    }
  }));

  // Reuse the garden, hotel and shoji material libraries rather than inventing
  // a separate visual language for every object in the casino.
  const shoji = createShojiMaterials();
  const garden = createGardenMaterials({ loadTextures: false });
  const decorRoot = new THREE.Group();
  decorRoot.position.set(x, 0, z);
  group.add(decorRoot);
  const decorKit = createKit(decorRoot, { x, z }, garden);
  const upperDecorRoot = new THREE.Group();
  upperDecorRoot.position.set(x, CASINO_UPPER_FLOOR_Y, z);
  group.add(upperDecorRoot);
  const upperKit = createKit(upperDecorRoot, { x, z }, garden);
  colliders.push(...createCasinoCollisionBoxes({ x, z }), ...createCasinoVerticalSupports({ x, z }));
  // A compact, comfortable stair replaces the oversized 39-step ramp.
  // Each tread has a dark timber riser, brass nosing and a continuous stringer.
  const stairX = -26.2;
  const railLength = CASINO_STAIR_STEPS * CASINO_STAIR_TREAD;
  for (let i = 0; i < CASINO_STAIR_STEPS; i++) {
    const centreZ = CASINO_STAIR_START_Z - (i + 0.5) * CASINO_STAIR_TREAD;
    // The top tread meets the upper floor slab; keep its face just below the slab's.
    const topY = (i + 1) * CASINO_STAIR_RISE - (i === CASINO_STAIR_STEPS - 1 ? 0.004 : 0);
    const treadDepth = CASINO_STAIR_TREAD + 0.025;
    box(stairX, topY - CASINO_STAIR_RISE / 2, centreZ,
      CASINO_STAIR_WIDTH, CASINO_STAIR_RISE, treadDepth, i % 2 ? gold : paleGold);
    box(stairX, topY - CASINO_STAIR_RISE + 0.012, centreZ,
      CASINO_STAIR_WIDTH - 0.08, 0.024, treadDepth + 0.015, dark);
    box(stairX, topY - 0.012, centreZ + CASINO_STAIR_TREAD / 2 - 0.018,
      CASINO_STAIR_WIDTH - 0.06, 0.035, 0.045, paleGold);
  }
  const stairSlope = Math.atan(CASINO_UPPER_FLOOR_Y / railLength);
  for (const side of [-1, 1]) {
    const railX = stairX + side * (CASINO_STAIR_WIDTH / 2 - 0.06);
    const stringer = addMesh(new THREE.BoxGeometry(0.16, 0.34, railLength + 0.12), dark,
      railX, 1.70, CASINO_STAIR_START_Z - railLength / 2);
    stringer.rotation.x = stairSlope;
    const handrail = addMesh(new THREE.BoxGeometry(0.12, 0.12, railLength + 0.18), paleGold,
      railX, CASINO_UPPER_FLOOR_Y / 2 + 0.96, CASINO_STAIR_START_Z - railLength / 2);
    handrail.rotation.x = stairSlope;
    for (let i = 0; i <= CASINO_STAIR_STEPS; i += 2) {
      const zOffset = i * CASINO_STAIR_TREAD;
      const y = (i + 1) * CASINO_STAIR_RISE + 0.48;
      box(railX, y, CASINO_STAIR_START_Z - zOffset,
        0.075, 0.96, 0.075, paleGold);
    }
  }
  // A framed landing makes the transition to the VIP floor deliberate.
  box(stairX, CASINO_UPPER_FLOOR_Y + 0.035, -19.55,
    CASINO_STAIR_WIDTH + 0.28, 0.07, 0.78, gold);
  box(stairX, CASINO_UPPER_FLOOR_Y + 0.078, -19.55,
    CASINO_STAIR_WIDTH + 0.12, 0.018, 0.62, dark);
  // The mezzanine balustrade uses a real rail-and-baluster rhythm, not a solid slab.
  const balconyRail = (startX, endX) => {
    const length = endX - startX;
    const centreX = (startX + endX) / 2;
    box(centreX, 4.02, -19.15, length, 0.075, 0.12, dark);
    box(centreX, 4.94, -19.15, length, 0.12, 0.16, paleGold);
    for (let px = startX + 0.12; px <= endX - 0.12; px += 0.72) {
      box(px, 4.48, -19.15, 0.055, 0.88, 0.07, paleGold);
    }
    for (const px of [startX, endX]) {
      box(px, 4.48, -19.15, 0.12, 1.08, 0.18, gold);
      box(px, 3.96, -19.15, 0.22, 0.12, 0.26, paleGold);
    }
  };
  // Leave a 2.8 m opening aligned with the stair and landing.
  balconyRail(-24.8, -7.8);
  balconyRail(-28.3, -27.6);
  colliders.push(
    { id: 'casino-mezzanine-guard-east', minX: x - 24.8, maxX: x - 7.8, minZ: z - 19.23, maxZ: z - 19.07, minY: CASINO_UPPER_FLOOR_Y, height: 5.06 },
    { id: 'casino-mezzanine-guard-west', minX: x - 28.3, maxX: x - 27.6, minZ: z - 19.23, maxZ: z - 19.07, minY: CASINO_UPPER_FLOOR_Y, height: 5.06 }
  );

  // Hotel-style masonry plinths and wall details use the same procedural brick
  // and stone maps as the garden hotel's exterior.
  const hotelBrick = masonryMaterial('brick', 0x6b3448);
  const hotelStone = masonryMaterial('stone', 0xc9bda8);

  // Warm coffered soffit breaks up the large dark underside visible from the
  // gaming floor. Shallow inlays stay above the 3.72 m camera clearance.
  for (const dx of [-26, -22, -18, -14, -10]) {
    for (const dz of [-24.45, -21.15]) {
      decorKit.box(dx, 3.695, dz, 3.28, 0.035, 2.42, shoji.wood);
      for (const side of [-1, 1]) {
        decorKit.box(dx + side * 1.57, 3.672, dz, 0.045, 0.018, 2.28, shoji.gold);
        decorKit.box(dx, 3.672, dz + side * 1.14, 3.18, 0.018, 0.045, shoji.gold);
      }
      decorKit.box(dx, 3.668, dz, 0.06, 0.018, 0.06, paleGold);
    }
  }
  for (const dz of [-25.8, -21.8, -14.2, -10.2]) {
    decorKit.box(-28.82, 0.34, dz, 0.22, 0.68, 0.72, hotelStone);
    decorKit.box(-7.18, 0.34, dz, 0.22, 0.68, 0.72, hotelStone);
    decorKit.box(-28.82, 1.7, dz, 0.14, 2.4, 0.36, hotelBrick);
    decorKit.box(-7.18, 1.7, dz, 0.14, 2.4, 0.36, hotelBrick);
  }

  // Tatami insets and the garden hotel's upholstered timber sofas make a quiet
  // Japanese-style VIP lounge behind the gaming floor.
  for (const dx of [-25, -16]) {
    const tatami = upperKit.mesh(new THREE.PlaneGeometry(3.6, 2.8), shoji.tatami, dx, 0.012, -22.9);
    tatami.rotation.x = -Math.PI / 2;
    for (const side of [-1, 1]) {
      upperKit.box(dx + side * 1.82, 0.035, -22.9, 0.055, 0.07, 2.86, shoji.lacquer);
    }
    for (const side of [-1, 1]) {
      upperKit.box(dx, 0.035, -22.9 + side * 1.42, 3.68, 0.07, 0.055, shoji.lacquer);
    }
    sofa(upperKit, garden, dx, -22.62, { faceYaw: 0 });
  }
  // Each VIP seating bay gets a tailored rug, a low brass-inlaid table and
  // paired wall sconces. The pieces are aligned to the sofa centres, not scattered.
  for (const dx of [-25, -16]) {
    const rug = upperKit.mesh(new THREE.PlaneGeometry(4.15, 3.18), shoji.tatami, dx, 0.018, -22.62);
    rug.rotation.x = -Math.PI / 2;
    for (const side of [-1, 1]) {
      upperKit.box(dx + side * 2.04, 0.035, -22.62, 0.045, 0.035, 3.12, shoji.gold);
      upperKit.box(dx, 0.035, -22.62 + side * 1.55, 4.08, 0.035, 0.045, shoji.gold);
    }

    // Low cocktail table: timber apron, stone top, brass feet and a small centre inlay.
    upperKit.box(dx, 0.39, -20.55, 1.62, 0.12, 0.72, shoji.wood);
    upperKit.box(dx, 0.48, -20.55, 1.72, 0.075, 0.80, hotelStone);
    upperKit.box(dx, 0.522, -20.55, 1.48, 0.012, 0.56, shoji.lacquer);
    upperKit.box(dx, 0.531, -20.55, 0.92, 0.008, 0.018, shoji.gold);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      upperKit.box(dx + sx * 0.68, 0.205, -20.55 + sz * 0.27,
        0.055, 0.37, 0.055, shoji.gold);
    }
    upperKit.solid(dx, -20.55, 1.72, 0.82, { height: 0.56 });

    // A small ceramic vase gives the table a focal point without blocking sightlines.
    upperKit.mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.19, 12),
      shoji.porcelain, dx, 0.66, -20.55);
    upperKit.mesh(new THREE.SphereGeometry(0.055, 10, 8),
      shoji.gold, dx, 0.78, -20.55);
  }

  // Recessed wall panels and warm sconces make the VIP room read as a finished interior.
  for (const dx of [-25, -16]) {
    upperKit.box(dx, 2.05, -26.78, 3.65, 2.55, 0.08, shoji.lacquer);
    upperKit.box(dx, 2.05, -26.72, 3.42, 2.32, 0.035, shoji.hinoki);
    upperKit.box(dx, 2.05, -26.69, 3.18, 2.08, 0.025, burgundy);
    for (const side of [-1, 1]) {
      upperKit.box(dx + side * 1.72, 2.05, -26.62, 0.055, 2.42, 0.055, shoji.gold);
    }
    upperKit.box(dx, 0.83, -26.62, 3.5, 0.06, 0.06, shoji.gold);
    upperKit.box(dx, 3.27, -26.62, 3.5, 0.06, 0.06, shoji.gold);
  }
  for (const dx of [-27.7, -22.3, -18.7, -13.3]) {
    upperKit.box(dx, 2.12, -26.56, 0.12, 0.56, 0.14, shoji.gold);
    upperKit.box(dx, 2.12, -26.46, 0.20, 0.34, 0.08, neon);
  }

  // garden/furniture.js registers three sit positions per sofa in decorKit.seats.
  // Forward them to installAiTestRoom(), whose returned seat list is consumed by
  // createPlayer's normal seating interaction for this room.
  seats.push(...upperKit.seats.map(seat => ({ ...seat, seatY: seat.seatY + CASINO_UPPER_FLOOR_Y })));
  // Forward the furniture kit's world-space sofa, planter and lantern bounds.
  colliders.push(...decorKit.colliders, ...upperKit.colliders.map(c => liftCasinoCollider(c)));

  // Gold-leaf pine byobu screens from the shoji room form an ornamental
  // backdrop for the lounge; each framed panel is a shared, existing asset.
  for (let i = 0; i < 4; i++) {
    const px = -24 + i * 4;
    const py = 1.62, pz = -10.25, width = 3.62, height = 2.28;
    // The art panel faces the gaming floor (+Z); timber rails sit on its front.
    decorKit.mesh(new THREE.PlaneGeometry(width, height), shoji.screen, px, py, pz + 0.105);
    for (const side of [-1, 1]) {
      decorKit.box(px + side * (width / 2), py, pz + 0.13, 0.105, height + 0.12, 0.14, shoji.hinoki);
    }
    for (const side of [-1, 1]) {
      decorKit.box(px, py + side * (height / 2), pz + 0.13, width + 0.10, 0.105, 0.14, shoji.hinoki);
    }
    for (let mullion = 1; mullion <= 3; mullion++) {
      decorKit.box(px - width / 2 + mullion * width / 4, py, pz + 0.14, 0.035, height - 0.12, 0.12, shoji.wood);
    }
    decorKit.box(px, 0.16, pz, 3.95, 0.22, 0.36, shoji.lacquer);
    decorKit.box(px, 2.92, pz, 3.94, 0.10, 0.24, shoji.gold);
  }

  // A framed hanging scroll reuses the shoji room's ink landscape texture.
  decorKit.box(-7.36, 2.0, -23.6, 0.12, 2.2, 1.25, shoji.hinoki);
  const scroll = decorKit.mesh(new THREE.PlaneGeometry(0.96, 1.98), shoji.landscape, -7.43, 2.0, -23.6);
  scroll.rotation.y = -Math.PI / 2;
  decorKit.box(-7.43, 3.08, -23.6, 0.15, 0.10, 1.36, shoji.lacquer);
  decorKit.box(-7.43, 0.92, -23.6, 0.15, 0.10, 1.36, shoji.lacquer);

  // The entrance stays completely open: no noren, hanging rails or crossbar
  // across the visitor's sightline. The slim side posts frame the threshold.

  // Garden-style flower beds, shrubs and Japanese lanterns frame the lounge.
  flowerBed(decorKit, garden, -27.35, -10.15, { width: 2.35, depth: 0.78, columns: 3, rows: 1 });
  flowerBed(decorKit, garden, -8.65, -10.15, { width: 2.35, depth: 0.78, columns: 3, rows: 1 });
  shrub(decorKit, garden, -27.1, -15.1, 2);
  shrub(decorKit, garden, -8.9, -15.1, 1);
  lamp(decorKit, garden, -27.15, -13.45);
  lamp(decorKit, garden, -8.85, -13.45);

  // A smaller hotel chandelier gives the VIP mezzanine its own warm focal point.
  createHotelChandelier(group, {
    x: x - 18, y: 5.18, z: z - 23.0, ceiling: 6.28, scale: 0.72,
    metalMaterial: paleGold, shadeMaterial: neon
  });

  // The mezzanine columns terminate in layered capitals and plinths, tying
  // the balcony structure into the same Art-Deco language as the entrance.
  for (const [dx, dz] of [[-28.1, -25.9], [-8.0, -25.9], [-28.1, -20.0], [-8.0, -20.0]]) {
    upperKit.box(dx, 1.86, dz, 0.42, 3.70, 0.42, shoji.lacquer);
    upperKit.box(dx, 3.66, dz, 0.62, 0.16, 0.62, shoji.gold);
    upperKit.box(dx, 0.16, dz, 0.62, 0.22, 0.62, shoji.gold);
    upperKit.box(dx, 3.79, dz, 0.50, 0.08, 0.50, paleGold);
  }

  // A quiet dry-garden vignette borrows the raked-gravel sheet and moss palette.
  const gravel = decorKit.mesh(new THREE.PlaneGeometry(2.1, 3.2), shoji.gravel, -27.55, 0.018, -20.2);
  gravel.rotation.x = -Math.PI / 2;
  decorKit.box(-27.55, 0.11, -18.58, 2.18, 0.20, 0.12, hotelStone);
  decorKit.box(-27.55, 0.11, -21.82, 2.18, 0.20, 0.12, hotelStone);
  for (const [dx, dz, scale] of [[-27.8, -19.3, 0.42], [-27.2, -20.6, 0.56], [-27.65, -21.1, 0.28]]) {
    const stone = decorKit.mesh(new THREE.IcosahedronGeometry(scale, 1), garden.stone, dx, scale * 0.48, dz);
    stone.scale.y = 0.55;
    decorKit.mesh(new THREE.SphereGeometry(scale * 0.22, 8, 6), shoji.moss, dx, scale * 0.65, dz);
  }

  // A low, detailed cashier podium combines hinoki, lacquer and brass.
  decorKit.box(-8.2, 0.58, -21.4, 2.0, 1.12, 1.15, shoji.lacquer);
  decorKit.box(-8.2, 1.18, -21.4, 2.18, 0.12, 1.28, shoji.hinoki);
  decorKit.box(-8.2, 1.26, -21.4, 1.98, 0.035, 1.10, shoji.gold);
  decorKit.box(-8.2, 1.52, -21.4, 1.52, 0.34, 0.12, dark);
  decorKit.box(-8.2, 1.52, -21.31, 1.28, 0.22, 0.035, neon);

  // A readable exchange sign sits above the cashier, framed like a hotel directory.
  decorKit.box(-7.36, 2.20, -21.4, 0.12, 0.92, 1.72, shoji.lacquer);
  decorKit.box(-7.44, 2.20, -21.4, 0.06, 0.78, 1.58, shoji.hinoki);
  const cashierCanvas = document.createElement('canvas');
  cashierCanvas.width = 512; cashierCanvas.height = 256;
  const cashierCtx = cashierCanvas.getContext('2d', { willReadFrequently: true });
  cashierCtx.fillStyle = '#2a1722'; cashierCtx.fillRect(0, 0, 512, 256);
  cashierCtx.strokeStyle = '#d6ad65'; cashierCtx.lineWidth = 9; cashierCtx.strokeRect(12, 12, 488, 232);
  cashierCtx.textAlign = 'center'; cashierCtx.textBaseline = 'middle';
  cashierCtx.fillStyle = '#f1dfb9';
  cashierCtx.font = 'bold 76px sans-serif';
  cashierCtx.fillText('両替', 256, 128);
  const cashierTexture = new THREE.CanvasTexture(cashierCanvas);
  cashierTexture.colorSpace = THREE.SRGBColorSpace;
  addMesh(new THREE.PlaneGeometry(1.48, 0.72),
    new THREE.MeshBasicMaterial({ map: cashierTexture }),
    -7.48, 2.20, -21.4, -Math.PI / 2);

  // Warm wall lanterns mark the porte-cochere entrance without narrowing it.
  for (const dz of [-20.55, -15.45]) {
    box(-6.27, 2.42, dz, 0.20, 0.42, 0.20, gold);
    box(-6.14, 2.42, dz, 0.10, 0.27, 0.12, neon);
  }
  // A small brass floor medallion makes the threshold legible from the promenade.
  torus(-6.35, 0.035, -18, 0.82, 0.035, paleGold);
  torus(-6.35, 0.038, -18, 0.62, 0.018, gold);

  // BIG WIN banner flashes over the slot row on a large payout.
  const bigWinBanner = addMesh(new THREE.PlaneGeometry(3.6, 0.85),
    new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0, depthWrite: false,
      map: canvasTexture(640, 152, (ctx, w, h) => {
        const gradient = ctx.createLinearGradient(0, 0, w, 0);
        gradient.addColorStop(0, '#7a2440');
        gradient.addColorStop(0.5, '#b51f3c');
        gradient.addColorStop(1, '#7a2440');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 6;
        ctx.strokeRect(8, 8, w - 16, h - 16);
        ctx.fillStyle = '#ffd166';
        ctx.font = 'bold 84px Georgia';
        ctx.textAlign = 'center';
        ctx.fillText('★ BIG WIN ★', w / 2, 108);
      })
    }), -18.25, 3.25, -24.55);
  bigWinBanner.castShadow = false;

  // Dice table: 7 or 11 wins double, a pair pays triple.
  box(-24.5, 0.8, -13.5, 2.6, 0.36, 1.9, gold);
  const diceFelt = addMesh(new THREE.PlaneGeometry(2.4, 1.7),
    new THREE.MeshStandardMaterial({
      roughness: 0.95,
      map: canvasTexture(384, 272, (ctx, w, h) => {
        ctx.fillStyle = '#5b1f3a';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 4;
        ctx.strokeRect(14, 14, w - 28, h - 28);
        ctx.fillStyle = '#f4e4c5';
        ctx.font = 'bold 44px Georgia';
        ctx.textAlign = 'center';
        ctx.fillText('DICE', w / 2, 66);
        ctx.font = 'bold 30px sans-serif';
        ctx.fillStyle = '#ffd166';
        ctx.fillText('7・11 で2倍 / ゾロ目3倍', w / 2, h - 34);
      })
    }), -24.5, 0.99, -13.5);
  diceFelt.rotation.x = -Math.PI / 2;
  const pipTexture = value => canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#fff8e8';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#b89b67';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    const spots = {
      1: [[0.5, 0.5]], 2: [[0.28, 0.28], [0.72, 0.72]],
      3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]],
      4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
      5: [[0.25, 0.25], [0.75, 0.25], [0.5, 0.5], [0.25, 0.75], [0.75, 0.75]],
      6: [[0.28, 0.22], [0.72, 0.22], [0.28, 0.5], [0.72, 0.5], [0.28, 0.78], [0.72, 0.78]]
    }[value];
    ctx.fillStyle = value === 1 ? '#b51f3c' : '#20202a';
    for (const [px, py] of spots) {
      ctx.beginPath();
      ctx.arc(px * w, py * h, value === 1 ? 17 : 12, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  const dice = [];
  for (let i = 0; i < 2; i++) {
    const die = addMesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), cream,
      -24.85 + i * 0.7, 1.16, -13.5);
    const top = addMesh(new THREE.PlaneGeometry(0.33, 0.33),
      new THREE.MeshBasicMaterial({ map: pipTexture(i + 3) }),
      -24.85 + i * 0.7, 1.335, -13.5);
    top.rotation.x = -Math.PI / 2;
    top.castShadow = false;
    dice.push({ die, top, phase: i * 1.7 });
  }
  let diceRoll = null;
  exhibit('ai-casino-dice', () => ({
    target: { x: x - 24.5, z: z - 11.9 }, reach: 1.8,
    name: 'ダイス',
    verb: diceRoll ? '転がり中…' : '振る ・ 10枚（7・11で2倍）',
    run: () => {
      if (diceRoll || chips < 10) { updateBoard(); return; }
      chips -= 10;
      const values = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
      diceRoll = { elapsed: 0, duration: 1.15, values };
      lastResult = 'ダイス転がり中…';
      updateBoard();
    }
  }));

  // A prize wheel on the west wall: ten chips a spin, up to 100 back.
  const wheelPrizes = [0, 20, 0, 50, 10, 0, 100, 20, 0, 30, 10, 0];
  const wheelColors = ['#263c43', '#0d7a58', '#263c43', '#7a2440', '#1d5f8a',
    '#263c43', '#b8860b', '#0d7a58', '#263c43', '#5b3a8a', '#1d5f8a', '#263c43'];
  box(-28.35, 0.75, -12, 0.5, 1.5, 0.5, dark);
  box(-28.35, 0.12, -12, 0.9, 0.24, 0.9, gold);
  const wheel = addMesh(new THREE.CircleGeometry(1.12, 48),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(512, 512, (ctx, w, h) => {
        const cx = w / 2, cy = h / 2, radius = w / 2 - 6;
        const seg = Math.PI * 2 / wheelPrizes.length;
        wheelPrizes.forEach((prize, i) => {
          ctx.fillStyle = wheelColors[i];
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, radius, -Math.PI / 2 + (i - 0.5) * seg, -Math.PI / 2 + (i + 0.5) * seg);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#d6ad65';
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(i * seg);
          ctx.fillStyle = prize === 100 ? '#ffd166' : '#fff8e8';
          ctx.font = 'bold 40px Georgia';
          ctx.textAlign = 'center';
          ctx.fillText(prize ? String(prize) : '×', 0, -radius + 58);
          ctx.restore();
        });
        ctx.fillStyle = '#d6ad65';
        ctx.beginPath();
        ctx.arc(cx, cy, 44, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#4a2c14';
        ctx.font = 'bold 34px Georgia';
        ctx.textAlign = 'center';
        ctx.fillText('★', cx, cy + 12);
      })
    }), -28.05, 2.05, -12, Math.PI / 2);
  wheel.castShadow = false;
  const wheelRim = addMesh(new THREE.TorusGeometry(1.14, 0.045, 10, 64), gold, -28.05, 2.05, -12);
  wheelRim.rotation.y = Math.PI / 2;
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2;
    addMesh(new THREE.SphereGeometry(0.04, 8, 6), bulbMaterials[i % 2],
      -27.98, 2.05 + Math.sin(a) * 1.26, -12 + Math.cos(a) * 1.26);
  }
  const pointer = addMesh(new THREE.ConeGeometry(0.09, 0.26, 4), rubyGlow, -27.95, 3.32, -12);
  pointer.rotation.x = Math.PI;
  let wheelSpin = null;
  let wheelAngle = 0;
  exhibit('ai-casino-wheel', () => ({
    target: { x: x - 26.6, z: z - 12 }, reach: 1.9,
    name: 'ラッキーホイール',
    verb: wheelSpin ? '回転中…' : '回す ・ 10枚（最大100）',
    run: () => {
      if (wheelSpin || chips < 10) { updateBoard(); return; }
      chips -= 10;
      const index = Math.floor(Math.random() * wheelPrizes.length);
      const seg = Math.PI * 2 / wheelPrizes.length;
      const target = wheelAngle + Math.PI * 10 - index * seg -
        ((wheelAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      wheelSpin = { from: wheelAngle, to: target, elapsed: 0, duration: 3.6, prize: wheelPrizes[index] };
      lastResult = 'ホイール回転中…';
      updateBoard();
    }
  }));

  // Confetti cannon by the entrance, purely for celebration.
  box(-8.6, 0.45, -14.2, 0.42, 0.9, 0.42, dark);
  const cannonBarrel = addMesh(new THREE.CylinderGeometry(0.13, 0.17, 0.7, 14), gold, -8.6, 1.12, -14.2);
  cannonBarrel.rotation.z = -0.5;
  const confettiCount = 220;
  const confettiPositions = new Float32Array(confettiCount * 3);
  const confettiColors = new Float32Array(confettiCount * 3);
  const confettiVelocity = new Float32Array(confettiCount * 3);
  const confettiPalette = [[1, 0.35, 0.5], [1, 0.82, 0.4], [0.37, 0.83, 0.75],
    [0.49, 0.83, 0.99], [0.65, 0.55, 0.98], [0.62, 0.89, 0.73]];
  for (let i = 0; i < confettiCount; i++) {
    confettiPositions[i * 3 + 1] = -5;
    const color = confettiPalette[i % confettiPalette.length];
    confettiColors.set(color, i * 3);
  }
  const confettiGeometry = new THREE.BufferGeometry();
  confettiGeometry.setAttribute('position', new THREE.BufferAttribute(confettiPositions, 3));
  confettiGeometry.setAttribute('color', new THREE.BufferAttribute(confettiColors, 3));
  const confetti = new THREE.Points(confettiGeometry, new THREE.PointsMaterial({
    size: 0.07, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false
  }));
  confetti.frustumCulled = false;
  group.add(confetti);
  let confettiLife = 0;
  exhibit('ai-casino-confetti', () => ({
    target: { x: x - 8.6, z: z - 13.0 }, reach: 1.7,
    name: '紙吹雪キャノン',
    verb: '撃つ（無料）',
    run: () => {
      confettiLife = 3.2;
      for (let i = 0; i < confettiCount; i++) {
        confettiPositions[i * 3] = x - 8.45;
        confettiPositions[i * 3 + 1] = 1.35;
        confettiPositions[i * 3 + 2] = z - 14.2;
        confettiVelocity[i * 3] = 0.8 + Math.random() * 2.2;
        confettiVelocity[i * 3 + 1] = 2.6 + Math.random() * 2.4;
        confettiVelocity[i * 3 + 2] = (Math.random() - 0.5) * 2.6;
      }
      confettiGeometry.attributes.position.needsUpdate = true;
      lastResult = '紙吹雪！';
      updateBoard();
    }
  }));

  exhibit('ai-casino-cashier', () => ({
    target: { x: x - 9.6, z: z - 21.4 }, reach: 1.6,
    name: '両替カウンター',
    verb: chips < 100 ? 'チップを100枚に補充' : 'チップは十分ある',
    run: () => {
      if (chips < 100) {
        chips = 100;
        lastResult = 'チップ補充';
      }
      updateBoard();
    }
  }));
  // Muse renovated this hall's finishes and slot rules; the plaque says so
  // without claiming the original build. Casino z is shifted by -35 upstream.
  nameplate?.(-7.32, 1.45, -15.5 - 35, -Math.PI / 2, 'Muse 改装');

  // A short lounge-settle gesture plays only for the six VIP sofa seats in this room.
  hooks.on('player:seated', seat => {
    if (host?.plugins?.get('portal')?.room() !== 'ai-test-room' || seat?.kind !== 'sofa') return;
    const localX = seat.x - x, localZ = seat.wz - z;
    const vip = [-25, -16].some(center => Math.abs(localX - center) < 1.3) && Math.abs(localZ + 22.52) < 0.65 && seat.seatY > CASINO_UPPER_FLOOR_Y;
    if (vip) casinoAnimations.play('loungeSettle');
  });

  // Patterned red carpet over the plain runner boxes.
  const carpet = addMesh(new THREE.PlaneGeometry(4.15, 13.8),
    new THREE.MeshStandardMaterial({
      roughness: 0.98,
      map: canvasTexture(256, 832, (ctx, w, h) => {
        const gradient = ctx.createLinearGradient(0, 0, w, 0);
        gradient.addColorStop(0, '#581c34');
        gradient.addColorStop(0.5, '#7a2440');
        gradient.addColorStop(1, '#581c34');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#d6ad65';
        ctx.lineWidth = 5;
        ctx.strokeRect(14, 14, w - 28, h - 28);
        ctx.strokeStyle = 'rgba(242,213,138,0.6)';
        ctx.lineWidth = 2;
        ctx.strokeRect(30, 30, w - 60, h - 60);
        ctx.fillStyle = 'rgba(242,213,138,0.75)';
        for (let i = 0; i < 12; i++) {
          const cy = 70 + i * 64;
          ctx.save();
          ctx.translate(w / 2, cy);
          ctx.rotate(Math.PI / 4);
          ctx.fillRect(-13, -13, 26, 26);
          ctx.restore();
          ctx.beginPath();
          ctx.arc(52, cy, 5, 0, Math.PI * 2);
          ctx.arc(w - 52, cy, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      })
    }), -18, 0.09, -18);
  carpet.rotation.x = -Math.PI / 2;
  // Soft light beams falling from the chandelier into the atrium.
  const beamMaterial = new THREE.MeshBasicMaterial({
    color: 0xffd58a, transparent: true, opacity: 0.045,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
  });
  for (const [radius, height, opacity] of [[2.6, 2.9, 0.04], [1.7, 2.9, 0.055], [0.9, 2.9, 0.07]]) {
    const beam = addMesh(new THREE.ConeGeometry(radius, height, 40, 1, true),
      beamMaterial.clone(), -18, 1.55, -18);
    beam.material.opacity = opacity;
    beam.castShadow = false;
    beam.receiveShadow = false;
  }
  // Gold dust drifting in the hall light.
  const dustCount = 220;
  const dustPositions = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = x - 27 + (i * 173 % 190) / 10;
    dustPositions[i * 3 + 1] = 0.4 + (i * 97 % 300) / 100;
    dustPositions[i * 3 + 2] = z - 25.5 + (i * 211 % 150) / 10;
  }
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dust = new THREE.Points(dustGeometry, new THREE.PointsMaterial({
    color: 0xf2d58a, size: 0.035, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false
  }));
  dust.frustumCulled = false;
  group.add(dust);
  // Chasing marquee bulbs framing the entrance opening.
  for (let i = 0; i < 17; i++) {
    addMesh(new THREE.SphereGeometry(0.045, 8, 6), bulbMaterials[i % 2],
      -6.82, 3.66, -20.4 + i * 0.3);
  }
  for (const sideZ of [-20.55, -15.45]) {
    for (let i = 0; i < 9; i++) {
      addMesh(new THREE.SphereGeometry(0.045, 8, 6), bulbMaterials[(i + 1) % 2],
        -6.82, 3.4 - i * 0.36, sideZ);
    }
  }

  // Coins fountain out of a winning slot's tray.
  const coinCount = 60;
  const coinPositions = new Float32Array(coinCount * 3);
  const coinVelocities = new Float32Array(coinCount * 3);
  const coinGeometry = new THREE.BufferGeometry();
  coinGeometry.setAttribute('position', new THREE.BufferAttribute(coinPositions, 3));
  const coinMaterial = new THREE.PointsMaterial({
    color: 0xffd166, size: 0.07, transparent: true, opacity: 0, depthWrite: false
  });
  const coins = new THREE.Points(coinGeometry, coinMaterial);
  coins.frustumCulled = false;
  group.add(coins);
  let coinLife = 0;
  const spawnCoins = (slot) => {
    for (let i = 0; i < coinCount; i++) {
      coinPositions[i * 3] = x + slot.dx + ((i * 37 % 100) / 100 - 0.5) * 0.7;
      coinPositions[i * 3 + 1] = 0.62;
      coinPositions[i * 3 + 2] = z - 23.75;
      coinVelocities[i * 3] = ((i * 53 % 100) / 100 - 0.5) * 1.1;
      coinVelocities[i * 3 + 1] = 1.6 + (i * 29 % 100) / 100 * 1.3;
      coinVelocities[i * 3 + 2] = 0.5 + (i * 71 % 100) / 100 * 0.7;
    }
    coinGeometry.attributes.position.needsUpdate = true;
    coinLife = 1.1;
  };

  // Ambient motion: spinning roulette, orbiting ball, slot reels, cards and dealer.
  let elapsed = 0;
  hooks.on('frame', dt => {
    if (!group.visible) return;
    elapsed += dt;
    rouletteAngle += dt * 1.1;
    if (ballSpin) {
      ballSpin.elapsed = Math.min(ballSpin.duration, ballSpin.elapsed + dt);
      const progress = ballSpin.elapsed / ballSpin.duration;
      const eased = 1 - Math.pow(1 - progress, 3);
      ballAngle = THREE.MathUtils.lerp(ballSpin.from, ballSpin.to, eased);
      if (ballSpin.elapsed >= ballSpin.duration) ballSpin = null;
    } else {
      ballAngle -= dt * 0.6;
    }
    rouletteWheel.rotation.y = rouletteAngle;
    rouletteRing.rotation.z = rouletteAngle * 0.45;
    ball.position.set(x - 18 + Math.cos(ballAngle) * 0.86, 1.39 + Math.sin(elapsed * 3) * 0.025, z - 17.5 + Math.sin(ballAngle) * 0.86);
    dealer.update(dt, elapsed);
    for (let i = rouletteBetChips.length - 1; i >= 0; i--) {
      const record = rouletteBetChips[i];
      record.elapsed = Math.min(record.duration, record.elapsed + dt);
      const progress = smooth(record.elapsed / record.duration, 0, 1);
      record.mesh.position.copy(record.from).lerp(record.to, progress);
      record.mesh.position.y += Math.sin(progress * Math.PI) * 0.18;
      if (record.elapsed >= record.duration) record.from.copy(record.to);
    }
    for (let i = dealingCards.length - 1; i >= 0; i--) {
      const record = dealingCards[i];
      record.elapsed = Math.min(record.duration, record.elapsed + dt);
      const progress = smooth(record.elapsed / record.duration, 0, 1);
      record.mesh.position.copy(record.from).lerp(record.to, progress);
      record.mesh.rotation.x = -0.34 * (1 - progress);
      record.mesh.rotation.z = Math.sin(progress * Math.PI) * 0.08;
      if (record.elapsed >= record.duration) dealingCards.splice(i, 1);
    }
    const chase = Math.sin(elapsed * 7) > 0;
    bulbMaterials[0].emissiveIntensity = chase ? 2.0 : 0.35;
    bulbMaterials[1].emissiveIntensity = chase ? 0.35 : 2.0;
    slotReels.forEach((slot, i) => {
      if (slot.leverPull > 0) {
        slot.leverPull = Math.max(0, slot.leverPull - dt);
        const pull = 1 - slot.leverPull / 0.62;
        slot.leverPivot.rotation.z = -0.12 + Math.sin(pull * Math.PI) * 0.72;
      } else {
        slot.leverPivot.rotation.z = THREE.MathUtils.damp(slot.leverPivot.rotation.z, -0.12, 10, dt);
      }
      if (slot.spinning > 0) {
        const spinDuration = slot.reach ? 3.1 : 2.25;
        slot.spinElapsed = Math.min(spinDuration, slot.spinElapsed + dt);
        slot.reels.forEach((reel, reelIndex) => {
          const target = slot.spinTargets[reelIndex];
          if (!target) return;
          const delay = slot.reelDelays[reelIndex] ?? 0;
          const progress = THREE.MathUtils.clamp(
            (slot.spinElapsed - delay) / (spinDuration - delay), 0, 1);
          const eased = 1 - Math.pow(1 - progress, 3);
          reel.rotation.x = THREE.MathUtils.lerp(target.from, target.to, eased);
        });
        slot.spinning = Math.max(0, spinDuration - slot.spinElapsed);
        if (slot.spinning === 0 && slot.winFlash > 0) spawnCoins(slot);
      }
      if (slot.winFlash > 0) slot.winFlash = Math.max(0, slot.winFlash - dt);
      slot.crown.rotation.y += dt * (0.8 + i * 0.12) * (slot.reach && slot.spinning > 0 ? 4 : 1);
      slot.crown.position.y = 2.68 + Math.sin(elapsed * 2 + slot.phase) * 0.07;
      const crownScale = 1 + (slot.winFlash > 0 ? Math.sin(elapsed * 14) * 0.25 + 0.25 : 0);
      slot.crown.scale.setScalar(crownScale);
    });
    if (coinLife > 0) {
      coinLife -= dt;
      for (let i = 0; i < coinCount; i++) {
        coinPositions[i * 3] += coinVelocities[i * 3] * dt;
        coinPositions[i * 3 + 1] += coinVelocities[i * 3 + 1] * dt;
        coinPositions[i * 3 + 2] += coinVelocities[i * 3 + 2] * dt;
        coinVelocities[i * 3 + 1] -= 4.4 * dt;
      }
      coinGeometry.attributes.position.needsUpdate = true;
      coinMaterial.opacity = Math.max(coinLife, 0) / 1.1;
    } else if (coinMaterial.opacity) {
      coinMaterial.opacity = 0;
    }
    if (wheelSpin) {
      wheelSpin.elapsed = Math.min(wheelSpin.duration, wheelSpin.elapsed + dt);
      const progress = wheelSpin.elapsed / wheelSpin.duration;
      const eased = 1 - Math.pow(1 - progress, 4);
      wheelAngle = THREE.MathUtils.lerp(wheelSpin.from, wheelSpin.to, eased);
      if (wheelSpin.elapsed >= wheelSpin.duration) {
        chips += wheelSpin.prize;
        lastResult = wheelSpin.prize ? 'ホイール +' + wheelSpin.prize : 'ホイール はずれ';
        wheelSpin = null;
        updateBoard();
      }
    }
    wheel.rotation.z = wheelAngle;
    if (confettiLife > 0) {
      confettiLife -= dt;
      for (let i = 0; i < confettiCount; i++) {
        confettiVelocity[i * 3 + 1] -= dt * 2.1;
        confettiVelocity[i * 3] *= 1 - dt * 0.7;
        confettiVelocity[i * 3 + 2] *= 1 - dt * 0.7;
        confettiPositions[i * 3] += confettiVelocity[i * 3] * dt +
          Math.sin(elapsed * 6 + i) * dt * 0.35;
        confettiPositions[i * 3 + 1] += confettiVelocity[i * 3 + 1] * dt;
        confettiPositions[i * 3 + 2] += confettiVelocity[i * 3 + 2] * dt;
        if (confettiPositions[i * 3 + 1] < 0.05) confettiPositions[i * 3 + 1] = 0.05;
      }
      confettiGeometry.attributes.position.needsUpdate = true;
      confetti.material.opacity = Math.min(0.95, confettiLife);
    }
    if (bigWinTimer > 0) {
      bigWinTimer -= dt;
      bigWinBanner.material.opacity = Math.min(1, bigWinTimer) *
        (0.72 + Math.sin(elapsed * 10) * 0.28);
      const scale = 1 + Math.sin(elapsed * 7) * 0.05;
      bigWinBanner.scale.set(scale, scale, 1);
    } else {
      bigWinBanner.material.opacity = 0;
    }
    if (diceRoll) {
      diceRoll.elapsed += dt;
      const progress = Math.min(1, diceRoll.elapsed / diceRoll.duration);
      dice.forEach(({ die, top, phase }, i) => {
        const bounce = Math.sin(progress * Math.PI) * 0.55;
        die.position.y = 1.16 + bounce;
        die.rotation.x = progress * (7 + phase);
        die.rotation.z = progress * (5 + phase * 2);
        top.position.y = 1.335 + bounce;
        top.visible = progress > 0.92;
        if (progress >= 1) {
          die.rotation.set(0, phase, 0);
          top.material.map?.dispose();
          top.material.map = pipTexture(diceRoll.values[i]);
          top.material.needsUpdate = true;
        }
      });
      if (progress >= 1) {
        const [a, b] = diceRoll.values;
        const payout = a === b ? 30 : (a + b === 7 || a + b === 11) ? 20 : 0;
        chips += payout;
        if (payout >= 30) bigWinTimer = 1.6;
        lastResult = 'ダイス ' + a + ' + ' + b + ' = ' + (a + b) +
          (payout ? ' +' + payout : '');
        diceRoll = null;
        updateBoard();
      }
    }
    dust.position.y = Math.sin(elapsed * 0.35) * 0.12;
    dust.rotation.y = Math.sin(elapsed * 0.05) * 0.02;
    neon.emissiveIntensity = 1.35 + Math.sin(elapsed * 2.2) * 0.18;
    rubyGlow.emissiveIntensity = 1.0 + Math.sin(elapsed * 3.1) * 0.25;
  }, { active: () => group.visible });

  return { getChips: () => chips, getLastResult: () => lastResult };
}
