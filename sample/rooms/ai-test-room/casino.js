import * as THREE from 'three';
import { createShojiMaterials } from '../which-shoji/materials.js';
import { createGardenMaterials, masonryMaterial } from '../garden/materials.js';
import { createKit, lamp, shrub, flowerBed } from '../garden/kit.js';
import { sofa } from '../garden/furniture.js';
import { createCasinoAnimations, createCasinoDealer } from './casino-animation.js';

const smooth = (value, from, to) => THREE.MathUtils.smoothstep(value, from, to);

export function installCasino({ x, z, group, box, material, exhibit, hooks, seats = [], host, localPlayer }) {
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
  box(-18, 3.9, -18, 22, 0.25, 18, dark);
  box(-29, 1.9, -23.4, 0.3, 3.8, 7.2, burgundy);
  box(-29, 1.9, -12.6, 0.3, 3.8, 7.2, burgundy);
  // A new doorway links the casino directly to the network lab on its west side.
  for (const dz of [-19.8, -16.2]) box(-28.82, 1.9, dz, 0.22, 3.8, 0.22, paleGold);
  box(-28.82, 3.78, -18, 0.24, 0.16, 3.85, gold);
  box(-29.5, 0.055, -18, 0.9, 0.11, 3.6, gold);
  box(-18, 1.9, -27, 22, 3.8, 0.3, burgundy);
  box(-18, 1.9, -9, 22, 3.8, 0.3, burgundy);
  box(-7, 1.9, -24.8, 0.3, 3.8, 4.4, burgundy);
  box(-7, 1.9, -11.2, 0.3, 3.8, 4.4, burgundy);
  box(-18, 0.015, -18, 5.2, 0.035, 15, burgundy);
  box(-18, 0.04, -18, 4.5, 0.035, 14.2, gold);
  box(-18, 0.065, -18, 4.15, 0.035, 13.8, burgundy);
  box(-6.8, 0.02, -18, 2.4, 0.08, 3.5, gold);

  // Art-deco wall pilasters, crown moulding and ceiling coffers.
  for (const dz of [-25.7, -22, -18, -14, -10.3]) {
    if (dz !== -18) {
      box(-28.78, 1.85, dz, 0.12, 3.45, 0.22, paleGold);
      box(-28.68, 0.28, dz, 0.28, 0.18, 0.5, gold);
    }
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

  // Entrance marquee and illuminated sign.
  box(-18, 3.05, -26.65, 9.5, 0.72, 0.18, gold);
  box(-18, 3.05, -26.52, 9.1, 0.5, 0.08, dark);
  light(-18, 3.05, -26.43, 8.7, 0.05, 0.04, neon);
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 1024; signCanvas.height = 256;
  const sc = signCanvas.getContext('2d');
  const grad = sc.createLinearGradient(0, 0, 1024, 256);
  grad.addColorStop(0, '#7c183d'); grad.addColorStop(0.5, '#221526'); grad.addColorStop(1, '#8a5522');
  sc.fillStyle = grad; sc.fillRect(0, 0, 1024, 256);
  sc.textAlign = 'center'; sc.shadowColor = '#ffc86b'; sc.shadowBlur = 22;
  sc.fillStyle = '#ffe6a5'; sc.font = 'bold 90px Georgia';
  sc.fillText('GOLDEN HALL', 512, 115);
  sc.font = 'bold 34px Georgia'; sc.fillText('★  CASINO  ★', 512, 190);
  const signTexture = new THREE.CanvasTexture(signCanvas);
  signTexture.colorSpace = THREE.SRGBColorSpace;
  addMesh(new THREE.PlaneGeometry(8.8, 2.2), new THREE.MeshBasicMaterial({ map: signTexture, side: THREE.DoubleSide }), -18, 3.05, -26.39, 0);

  // Grand chandelier, layered rings and crystal drops.
  for (const [r, y, tube] of [[1.65, 3.55, 0.07], [1.25, 3.25, 0.055], [0.78, 3.02, 0.045]]) {
    torus(-18, y, -18, r, tube, paleGold);
  }
  const chandelierCore = addMesh(new THREE.CylinderGeometry(0.25, 0.55, 0.55, 12), neon, -18, 3.15, -18);
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    const dx = -18 + Math.cos(a) * 1.48, dz = -18 + Math.sin(a) * 1.48;
    addMesh(new THREE.SphereGeometry(0.12, 10, 8), neon, dx - x, 3.35, dz - z);
    addMesh(new THREE.ConeGeometry(0.07, 0.42, 6), paleGold, dx - x, 3.03, dz - z);
  }
  for (const dx of [-25, -18, -11]) for (const dz of [-23, -18, -13]) {
    light(dx, 3.72, dz, 0.65, 0.05, 0.65);
  }

  let chips = 100;
  let status = 'WELCOME — 100 STARTING CHIPS';
  let boardMesh;
  let lastResult = '—';
  const updateBoard = () => {
    const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 360;
    const c = canvas.getContext('2d');
    const g = c.createLinearGradient(0, 0, 1024, 360);
    g.addColorStop(0, '#11131e'); g.addColorStop(0.5, '#272035'); g.addColorStop(1, '#11131e');
    c.fillStyle = g; c.fillRect(0, 0, 1024, 360);
    c.strokeStyle = '#d6ad65'; c.lineWidth = 8; c.strokeRect(14, 14, 996, 332);
    c.textAlign = 'center'; c.fillStyle = '#f8d990'; c.font = 'bold 54px Georgia';
    c.fillText('GOLDEN HALL  •  PLAYER LOUNGE', 512, 85);
    c.fillStyle = '#fff4d8'; c.font = 'bold 48px sans-serif'; c.fillText('✦  ' + chips + ' CHIPS  ✦', 512, 170);
    c.fillStyle = '#e7c98e'; c.font = '30px sans-serif'; c.fillText(status, 512, 245);
    c.fillStyle = '#aaa0b5'; c.font = '22px sans-serif'; c.fillText('SLOTS  •  ROULETTE  •  BLACKJACK', 512, 305);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    if (boardMesh) {
      boardMesh.material.map?.dispose(); boardMesh.material.map = texture; boardMesh.material.needsUpdate = true;
    } else {
      boardMesh = addMesh(new THREE.PlaneGeometry(8.4, 2.95),
        new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }), -18, 2.35, -26.39);
    }
  };
  updateBoard();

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

  // Four slot cabinets with animated reel windows and jackpot crowns.
  const slotReels = [];
  const symbols = ['7', '★', '♦', '♠', '♥', '◆', '7'];
  for (let i = 0; i < 4; i++) {
    const dx = -25 + i * 4.5;
    box(dx, 1.12, -24.8, 1.85, 2.25, 1.15, dark);
    box(dx, 2.22, -24.12, 1.52, 0.1, 0.14, gold);
    box(dx, 1.58, -24.13, 1.48, 1.0, 0.1, gold);
    box(dx, 1.58, -24.055, 1.32, 0.84, 0.06, felt);
    const reelGroup = new THREE.Group();
    reelGroup.position.set(x + dx, 1.58, z - 24.015);
    group.add(reelGroup);
    for (let r = 0; r < 3; r++) {
      const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 128;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#f8edcf'; ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = '#8b173b'; ctx.font = 'bold 90px Georgia'; ctx.textAlign = 'center'; ctx.fillText(symbols[(i + r) % symbols.length], 64, 98);
      const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.64), new THREE.MeshBasicMaterial({ map: tex }));
      face.position.set((r - 1) * 0.42, 0, 0.035); reelGroup.add(face);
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
    slotReels.push({ reelGroup, crown, leverPivot, leverKnob, leverPull: 0, phase: i * 0.7, spinning: 0, dx, index: i });
    exhibit('ai-casino-slot-' + i, () => ({
      target: { x: x + dx, z: z - 23.7 }, reach: 1.8,
      name: 'Golden Slot ' + (i + 1), verb: 'SPIN • 10 CHIPS',
      run: () => {
        if (chips < 10) { status = 'NOT ENOUGH CHIPS — VISIT THE CASH DESK'; updateBoard(); return; }
        chips -= 10;
        const roll = Array.from({ length: 3 }, () => Math.floor(Math.random() * 7));
        const payout = roll.every(v => v === 0) ? 150 : roll.every(v => v === roll[0]) ? 90 :
          (roll[0] === roll[1] || roll[1] === roll[2] || roll[0] === roll[2]) ? 25 : 0;
        chips += payout;
        status = payout ? 'SLOT JACKPOT!  +' + payout + ' CHIPS' : 'SLOTS: ' + roll.map(v => symbols[v]).join('  ') + '  — TRY AGAIN';
        const slot = slotReels[i];
        slot.spinning = 1.4;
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

  // Oval roulette table with numbered pockets, a moving ball and a clear bet rule.
  box(-18, 0.82, -17.5, 6.2, 0.38, 3.7, gold);
  box(-18, 1.035, -17.5, 5.8, 0.12, 3.35, felt);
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
  exhibit('ai-casino-roulette', () => ({
    target: { x: x - 18, z: z - 15.0 }, reach: 2.1, name: 'European Roulette',
    verb: 'BET EVEN • 10 CHIPS',
    run: () => {
      if (chips < 10) { status = 'NOT ENOUGH CHIPS'; updateBoard(); return; }
      chips -= 10;
      const n = Math.floor(Math.random() * 37);
      const win = n !== 0 && n % 2 === 0 ? 20 : 0;
      chips += win; lastResult = String(n);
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
      status = 'ROULETTE ' + n + (win ? ' — EVEN!  +20 CHIPS' : ' — HOUSE WINS');
      rouletteAngle += Math.PI * 8; ballAngle += Math.PI * 12;
      updateBoard();
    }
  }));

  // Blackjack table with a proper dealer/player comparison and natural 21 bonus.
  box(-11, 0.82, -17.5, 5.4, 0.38, 3.4, gold);
  box(-11, 1.035, -17.5, 5.0, 0.12, 3.05, felt);
  torus(-11, 1.105, -17.5, 1.05, 0.018, paleGold);
  const dealingCards = [];
  const drawCard = (dx, dz, value, suit, index, hand) => {
    const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 180;
    const c = canvas.getContext('2d'); c.fillStyle = '#fff8e8'; c.fillRect(0, 0, 128, 180);
    c.strokeStyle = '#b89b67'; c.lineWidth = 5; c.strokeRect(4, 4, 120, 172);
    c.fillStyle = suit === '♥' || suit === '♦' ? '#a51f3c' : '#20202a';
    c.font = 'bold 45px Georgia'; c.fillText(value, 12, 50); c.font = '58px Georgia'; c.fillText(suit, 36, 122);
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
    const target = new THREE.Vector3(x + dx + index * 0.48, 1.13, z + dz);
    const start = new THREE.Vector3(x - 11 + (hand === 'player' ? -0.25 : 0.25) + index * 0.07,
      1.66, z - 19.42 - index * 0.055);
    const card = addMesh(new THREE.PlaneGeometry(0.42, 0.62),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
      start.x - x, start.y, start.z - z, -0.08);
    dealingCards.push({ mesh: card, from: start, to: target, elapsed: 0, duration: 0.56 + index * 0.08 });
    return card;
  };
  let handCards = [];
  const cardValue = n => n === 1 ? 11 : Math.min(n, 10);
  const scoreHand = hand => {
    let total = hand.reduce((s, n) => s + cardValue(n), 0);
    let aces = hand.filter(n => n === 1).length;
    while (total > 21 && aces--) total -= 10;
    return total;
  };
  exhibit('ai-casino-blackjack', () => ({
    target: { x: x - 11, z: z - 15.0 }, reach: 2.1, name: 'Blackjack 21',
    verb: 'DEAL • 10 CHIPS',
    run: () => {
      if (chips < 10) { status = 'NOT ENOUGH CHIPS'; updateBoard(); return; }
      chips -= 10;
      handCards.forEach(card => { group.remove(card); card.geometry.dispose(); card.material.map?.dispose(); card.material.dispose(); });
      handCards = [];
      dealingCards.length = 0;
      const draw = () => 1 + Math.floor(Math.random() * 13);
      const player = [draw(), draw()], dealer = [draw(), draw()];
      const p = scoreHand(player), d = scoreHand(dealer);
      const payout = p === 21 && d !== 21 ? 25 : p > d && p <= 21 ? 20 : p === d ? 10 : 0;
      chips += payout;
      const names = n => n === 1 ? 'A' : n === 11 ? 'J' : n === 12 ? 'Q' : n === 13 ? 'K' : String(n);
      player.forEach((n, i) => handCards.push(drawCard(-12.1, -16.25, names(n), ['♠','♥','♦','♣'][i], i, 'player')));
      dealer.forEach((n, i) => handCards.push(drawCard(-9.9, -18.1, names(n), ['♣','♦'][i], i, 'dealer')));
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
      status = 'YOU ' + p + '  /  DEALER ' + d + (p === 21 && d !== 21 ? ' — BLACKJACK +25' : payout ? ' — WIN +' + payout : p === d ? ' — PUSH' : ' — DEALER WINS');
      updateBoard();
    }
  }));

  // A separate greeting spot at the blackjack table lets visitors meet the
  // dealer without starting a hand. The dealer's wave is a real animated rig.
  exhibit('ai-casino-dealer-greeting', () => ({
    target: { x: x - 8.05, z: z - 15.0 },
    reach: 1.65,
    name: 'Golden Hall Dealer',
    verb: 'GREET',
    run: () => {
      dealer.greet();
      status = 'WELCOME TO GOLDEN HALL';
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

  // Hotel-style masonry plinths and wall details use the same procedural brick
  // and stone maps as the garden hotel's exterior.
  const hotelBrick = masonryMaterial('brick', 0x6b3448);
  const hotelStone = masonryMaterial('stone', 0xc9bda8);
  for (const dz of [-25.8, -21.8, -14.2, -10.2]) {
    decorKit.box(-28.82, 0.34, dz, 0.22, 0.68, 0.72, hotelStone);
    decorKit.box(-7.18, 0.34, dz, 0.22, 0.68, 0.72, hotelStone);
    decorKit.box(-28.82, 1.7, dz, 0.14, 2.4, 0.36, hotelBrick);
    decorKit.box(-7.18, 1.7, dz, 0.14, 2.4, 0.36, hotelBrick);
  }

  // Tatami insets and the garden hotel's upholstered timber sofas make a quiet
  // Japanese-style VIP lounge behind the gaming floor.
  for (const dx of [-25, -11]) {
    const tatami = decorKit.mesh(new THREE.PlaneGeometry(3.6, 2.8), shoji.tatami, dx, 0.012, -12.35);
    tatami.rotation.x = -Math.PI / 2;
    for (const side of [-1, 1]) {
      decorKit.box(dx + side * 1.82, 0.035, -12.35, 0.055, 0.07, 2.86, shoji.lacquer);
    }
    for (const side of [-1, 1]) {
      decorKit.box(dx, 0.035, -12.35 + side * 1.42, 3.68, 0.07, 0.055, shoji.lacquer);
    }
    sofa(decorKit, garden, dx, -12.1, { faceYaw: 0 });
  }
  // garden/furniture.js registers three sit positions per sofa in decorKit.seats.
  // Forward them to installAiTestRoom(), whose returned seat list is consumed by
  // createPlayer's normal seating interaction for this area.
  seats.push(...decorKit.seats);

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
  decorKit.box(-7.72, 2.0, -22.0, 0.12, 2.2, 1.25, shoji.hinoki);
  const scroll = decorKit.mesh(new THREE.PlaneGeometry(0.96, 1.98), shoji.landscape, -7.64, 2.0, -22.0);
  scroll.rotation.y = -Math.PI / 2;
  decorKit.box(-7.54, 3.08, -22.0, 0.15, 0.10, 1.36, shoji.lacquer);
  decorKit.box(-7.54, 0.92, -22.0, 0.15, 0.10, 1.36, shoji.lacquer);

  // Indigo noren curtains soften the wide entrance from gallery B.
  for (const dz of [-19.55, -18.55, -17.55, -16.55]) {
    const curtain = decorKit.mesh(new THREE.PlaneGeometry(0.92, 0.92), shoji.noren, -7.12, 2.72, dz);
    curtain.rotation.y = -Math.PI / 2;
    decorKit.box(-7.10, 3.23, dz, 0.10, 0.10, 0.98, shoji.hinoki);
  }
  decorKit.box(-7.18, 3.34, -18.05, 0.16, 0.12, 4.55, shoji.gold);

  // Garden-style flower beds, shrubs and Japanese lanterns frame the lounge.
  flowerBed(decorKit, garden, -27.35, -10.15, { width: 2.35, depth: 0.78, columns: 3, rows: 1 });
  flowerBed(decorKit, garden, -8.65, -10.15, { width: 2.35, depth: 0.78, columns: 3, rows: 1 });
  shrub(decorKit, garden, -27.1, -15.1, 2);
  shrub(decorKit, garden, -8.9, -15.1, 1);
  lamp(decorKit, garden, -27.15, -13.45);
  lamp(decorKit, garden, -8.85, -13.45);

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

  // A short lounge-settle gesture plays only for the six VIP sofa seats in this room.
  hooks.on('player:seated', seat => {
    if (host?.plugins?.get('portal')?.area() !== 'ai-test-room' || seat?.kind !== 'sofa') return;
    const localX = seat.x - x, localZ = seat.wz - z;
    const vip = [-25, -11].some(center => Math.abs(localX - center) < 1.3) && Math.abs(localZ + 12) < 0.65;
    if (vip) casinoAnimations.play('loungeSettle');
  });

  // Ambient motion: spinning roulette, orbiting ball, slot reels, cards and dealer.
  let elapsed = 0;
  hooks.on('frame', dt => {
    if (!group.visible) return;
    elapsed += dt;
    rouletteAngle += dt * 1.1;
    ballAngle -= dt * 2.4;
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
    slotReels.forEach((slot, i) => {
      if (slot.leverPull > 0) {
        slot.leverPull = Math.max(0, slot.leverPull - dt);
        const pull = 1 - slot.leverPull / 0.62;
        slot.leverPivot.rotation.z = -0.12 + Math.sin(pull * Math.PI) * 0.72;
      } else {
        slot.leverPivot.rotation.z = THREE.MathUtils.damp(slot.leverPivot.rotation.z, -0.12, 10, dt);
      }
      if (slot.spinning > 0) {
        slot.spinning = Math.max(0, slot.spinning - dt);
        slot.reelGroup.rotation.y += dt * 16;
      } else {
        slot.reelGroup.rotation.y = Math.sin(elapsed * 1.3 + slot.phase) * 0.035;
      }
      slot.crown.rotation.y += dt * (0.8 + i * 0.12);
      slot.crown.position.y = 2.68 + Math.sin(elapsed * 2 + slot.phase) * 0.07;
    });
    chandelierCore.rotation.y += dt * 0.25;
    neon.emissiveIntensity = 1.35 + Math.sin(elapsed * 2.2) * 0.18;
    rubyGlow.emissiveIntensity = 1.0 + Math.sin(elapsed * 3.1) * 0.25;
  });

  return { getChips: () => chips, getLastResult: () => lastResult };
}
