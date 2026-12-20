import * as THREE from 'three';

export function installCasino({ x, z, group, box, material, exhibit, hooks }) {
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
  box(-29, 1.9, -18, 0.3, 3.8, 18, burgundy);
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
    box(-28.78, 1.85, dz, 0.12, 3.45, 0.22, paleGold);
    box(-7.22, 1.85, dz, 0.12, 3.45, 0.22, paleGold);
    box(-28.68, 0.28, dz, 0.28, 0.18, 0.5, gold);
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
  const chipMats = [rubyGlow, neon, felt, paleGold];
  const makeChipStack = (dx, dz, count, mat) => {
    for (let i = 0; i < count; i++) {
      const chip = addMesh(new THREE.CylinderGeometry(0.19, 0.19, 0.07, 24), mat, dx, 0.24 + i * 0.075, dz);
      chip.rotation.z = (i % 2) * 0.025;
      torus(dx, 0.24 + i * 0.075 + 0.036, dz, 0.145, 0.012, cream, 0);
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
    box(dx, 0.35, -24.02, 1.4, 0.36, 0.6, gold);
    light(dx, 0.56, -23.7, 0.7, 0.04, 0.05, rubyGlow);
    slotReels.push({ reelGroup, crown, phase: i * 0.7, spinning: 0, dx, index: i });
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
        slotReels[i].spinning = 1.4;
        updateBoard();
      }
    }));
  }

  // Oval roulette table with numbered pockets, a moving ball and a clear bet rule.
  box(-18, 0.82, -17.5, 6.2, 0.38, 3.7, gold);
  box(-18, 1.035, -17.5, 5.8, 0.12, 3.35, felt);
  const rouletteWheel = addMesh(new THREE.CylinderGeometry(1.08, 1.08, 0.16, 48), dark, -18, 1.18, -17.5);
  const rouletteRing = torus(-18, 1.275, -17.5, 0.95, 0.12, gold, 0);
  const pocketColors = [rubyGlow, dark, felt];
  for (let i = 0; i < 37; i++) {
    const a = i / 37 * Math.PI * 2;
    const pocket = addMesh(new THREE.BoxGeometry(0.13, 0.035, 0.22), pocketColors[i === 0 ? 2 : i % 2], -18 + Math.cos(a) * 0.83, 1.29, -17.5 + Math.sin(a) * 0.83, -a);
    pocket.userData.number = i;
  }
  const ball = addMesh(new THREE.SphereGeometry(0.09, 12, 10), cream, -18 + 0.85, 1.38, -17.5);
  let rouletteAngle = 0, ballAngle = 0;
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
      status = 'ROULETTE ' + n + (win ? ' — EVEN!  +20 CHIPS' : ' — HOUSE WINS');
      rouletteAngle += Math.PI * 8; ballAngle += Math.PI * 12;
      updateBoard();
    }
  }));

  // Blackjack table with a proper dealer/player comparison and natural 21 bonus.
  box(-11, 0.82, -17.5, 5.4, 0.38, 3.4, gold);
  box(-11, 1.035, -17.5, 5.0, 0.12, 3.05, felt);
  torus(-11, 1.105, -17.5, 1.05, 0.018, paleGold, 0);
  const cardMat = new THREE.MeshStandardMaterial({ color: 0xfff6df, roughness: 0.65 });
  const drawCard = (dx, dz, value, suit, index) => {
    const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 180;
    const c = canvas.getContext('2d'); c.fillStyle = '#fff8e8'; c.fillRect(0, 0, 128, 180);
    c.strokeStyle = '#b89b67'; c.lineWidth = 5; c.strokeRect(4, 4, 120, 172);
    c.fillStyle = suit === '♥' || suit === '♦' ? '#a51f3c' : '#20202a';
    c.font = 'bold 45px Georgia'; c.fillText(value, 12, 50); c.font = '58px Georgia'; c.fillText(suit, 36, 122);
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
    return addMesh(new THREE.PlaneGeometry(0.42, 0.62), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }), dx + index * 0.48, 1.13, dz, -0.08);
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
      const draw = () => 1 + Math.floor(Math.random() * 13);
      const player = [draw(), draw()], dealer = [draw(), draw()];
      const p = scoreHand(player), d = scoreHand(dealer);
      const payout = p === 21 && d !== 21 ? 25 : p > d && p <= 21 ? 20 : p === d ? 10 : 0;
      chips += payout;
      const names = n => n === 1 ? 'A' : n === 11 ? 'J' : n === 12 ? 'Q' : n === 13 ? 'K' : String(n);
      player.forEach((n, i) => handCards.push(drawCard(-12.1, -17.25, names(n), ['♠','♥','♦','♣'][i], i)));
      dealer.forEach((n, i) => handCards.push(drawCard(-9.9, -18.1, names(n), ['♣','♦'][i], i)));
      status = 'YOU ' + p + '  /  DEALER ' + d + (p === 21 && d !== 21 ? ' — BLACKJACK +25' : payout ? ' — WIN +' + payout : p === d ? ' — PUSH' : ' — DEALER WINS');
      updateBoard();
    }
  }));

  // Lounge seating, side tables and a small cashier podium (decorative).
  for (const dx of [-26, -10]) {
    box(dx, 0.42, -12.1, 2.0, 0.75, 0.9, burgundy);
    box(dx, 0.83, -12.1, 2.05, 0.12, 0.95, gold);
    for (const side of [-1, 1]) {
      box(dx + side * 0.82, 0.28, -12.1, 0.12, 0.55, 0.75, gold);
    }
  }
  box(-8.2, 0.62, -21.4, 1.8, 1.2, 1.0, dark);
  box(-8.2, 1.25, -21.4, 2.0, 0.12, 1.2, gold);
  box(-8.2, 1.4, -21.4, 1.4, 0.18, 0.08, neon);

  // Ambient motion: spinning roulette, orbiting ball, slot reels and marquee sparkle.
  let elapsed = 0;
  hooks.on('frame', dt => {
    if (!group.visible) return;
    elapsed += dt;
    rouletteAngle += dt * 1.1;
    ballAngle -= dt * 2.4;
    rouletteWheel.rotation.y = rouletteAngle;
    rouletteRing.rotation.z = rouletteAngle * 0.45;
    ball.position.set(x - 18 + Math.cos(ballAngle) * 0.86, 1.39 + Math.sin(elapsed * 3) * 0.025, z - 17.5 + Math.sin(ballAngle) * 0.86);
    slotReels.forEach((slot, i) => {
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
