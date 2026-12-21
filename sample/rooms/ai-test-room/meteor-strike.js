import * as THREE from 'three';
import { roomPoint } from './layout.js';

export function installMeteorStrike({ x, z, group, box, material, canvasTexture, exhibit, hooks, text, wood, wall, trim, colliders, partitions, host, nameplate, isNearby = () => true }) {
  // B: a meteor timing game in the north-west corner. One button starts a
  // ten-round game and strikes each round: stop the comet inside the golden
  // arc to score, with accuracy points, a streak bonus, a shrinking target
  // and a faster comet every round. Ten lamps record hits and misses.
  // Connected to a multiplayer room it becomes a versus game instead: the
  // host runs the rounds, everyone strikes once per round, and the highest
  // score after ten rounds wins. Guests send their strike angle to the host,
  // who judges it and broadcasts the scoreboard.
  // Rounds 5 and 10 are fever rounds worth double points, the target starts
  // drifting and the comet pulses in speed from round 3, a near miss still
  // grazes for a few points without breaking the streak, and a player who
  // falls far behind in versus gets a wider target to come back with.
  const game = roomPoint('B', -3.6, -4.35);
  const boardY = 1.62, ringRadius = 0.78, rounds = 10;
  // A session-only leaderboard sits beside the game, facing the room.
  const rankingX = game.x - 1.95;
  box(rankingX, 1.58, game.z + 0.1, 0.95, 1.55, 0.1, wall);
  box(rankingX, 1.58, game.z + 0.17, 0.89, 1.49, 0.035, material(0x101d2b));
  const rankingTexture = canvasTexture(512, 768, (ctx, w, h) => {
    ctx.fillStyle = '#101d2b';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#75d9e8';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, w - 20, h - 20);
  });
  const rankingFace = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.43),
    new THREE.MeshBasicMaterial({ map: rankingTexture }));
  rankingFace.position.set(x + rankingX, 1.58, z + game.z + 0.195);
  group.add(rankingFace);
  const rankingContext = rankingTexture.image.getContext('2d');
  let rankingSignature = '';
  box(game.x, 1.5, game.z, 2.7, 2.35, 0.14, wall);
  box(game.x, 1.5, game.z + 0.09, 2.5, 2.15, 0.04, material(0x14202e));
  // A painted nebula board behind the ring: milky way, coloured clouds
  // and a ringed planet rising over a dark horizon.
  const board = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.15),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(640, 550, (ctx, w, h) => {
        const gradient = ctx.createLinearGradient(0, 0, w, h);
        gradient.addColorStop(0, '#0b1030');
        gradient.addColorStop(0.5, '#16224e');
        gradient.addColorStop(1, '#0a2a3e');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
        for (const [cx, cy, r, color] of [
          [0.22, 0.3, 210, 'rgba(124,58,237,0.5)'], [0.78, 0.24, 190, 'rgba(14,165,183,0.45)'],
          [0.62, 0.62, 230, 'rgba(219,39,119,0.32)'], [0.3, 0.78, 180, 'rgba(245,158,11,0.28)']
        ]) {
          const nebula = ctx.createRadialGradient(w * cx, h * cy, 4, w * cx, h * cy, r);
          nebula.addColorStop(0, color);
          nebula.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = nebula;
          ctx.fillRect(0, 0, w, h);
        }
        for (let i = 0; i < 340; i++) {
          const band = i < 200;
          const sx = band ? (i * 37 % w) : (i * 149 + 23) % w;
          const sy = band
            ? h * 0.82 - sx * 0.62 + ((i * 53) % 90 - 45)
            : (i * 211 + 11) % h;
          ctx.fillStyle = `rgba(255,255,255,${0.35 + (i % 6) * 0.11})`;
          ctx.beginPath();
          ctx.arc(sx, sy, i % 17 === 0 ? 2.4 : 1.1, 0, Math.PI * 2);
          ctx.fill();
        }
        const planet = ctx.createRadialGradient(w * 0.82, h * 0.86, 6, w * 0.86, h * 0.92, 120);
        planet.addColorStop(0, '#f9d7a8');
        planet.addColorStop(0.55, '#e88a5a');
        planet.addColorStop(1, '#7a3b5e');
        ctx.fillStyle = planet;
        ctx.beginPath();
        ctx.arc(w * 0.86, h * 0.94, 92, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(249,215,168,0.8)';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.ellipse(w * 0.86, h * 0.94, 142, 30, -0.32, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#070d1f';
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let i = 0; i <= 10; i++) {
          ctx.lineTo(w * i / 10, h * (0.93 + Math.sin(i * 2.1) * 0.025));
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      })
    }));
  board.position.set(x + game.x, 1.5, z + game.z + 0.115);
  group.add(board);
  box(game.x, 0.32, game.z + 0.45, 2.2, 0.64, 0.8, wood);
  colliders.push({ minX: x + game.x - 1.35, maxX: x + game.x + 1.35,
    minZ: z + game.z - 0.1, maxZ: z + game.z + 0.85, topY: 2.68 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(ringRadius, 0.025, 8, 72),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(512, 16, (ctx, w, h) => {
        const gradient = ctx.createLinearGradient(0, 0, w, 0);
        for (const [at, color] of [[0, '#38bdf8'], [0.25, '#a78bfa'], [0.5, '#f472b6'],
          [0.75, '#f5bd68'], [1, '#38bdf8']]) gradient.addColorStop(at, color);
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
      })
    }));
  ring.position.set(x + game.x, boardY, z + game.z + 0.14);
  group.add(ring);
  for (let i = 0; i < 24; i++) {
    const star = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 5),
      new THREE.MeshBasicMaterial({ color: 0xcfe8ff }));
    const starAngle = i * 2.399, radius = 0.25 + (i * 37 % 100) / 100 * 0.85;
    star.position.set(x + game.x + Math.cos(starAngle) * radius,
      boardY + Math.sin(starAngle) * radius * 0.82, z + game.z + 0.13);
    group.add(star);
  }
  const mp = () => host.plugins.get('multiplayer');
  const ai = () => host.plugins.get('ai-companion');
  const AI_ID = 'ai-companion';
  const connected = () => mp()?.isConnected?.() === true;
  const selfId = () => versus ? (mp()?.selfId?.() ?? 'local') : 'local';
  const isHost = () => !connected() || mp().isHost();
  let state = 'idle', versus = false, round = 0, best = 0;
  let angle = 0, targetAngle = Math.PI / 2, baseTargetAngle = Math.PI / 2;
  let flash = 0, roundTime = 0, publishClock = 0, matchTime = 0, feedback = null;
  let reaction = null, reactionTime = 0, reactionEmote = null, reactionEmoteTime = 0;
  let players = ['local'], scores = { local: 0 }, streaks = { local: 0 };
  let struck = [], results = { local: [] }, winner = null;
  let aiTurnRound = -1, aiTurnElapsed = 0;
  const threshold = () => Math.max(0.34 - round * 0.018, 0.17);
  const speed = () => (1.55 + round * 0.24) * (round % 2 ? -1 : 1);
  const fever = () => round === 4 || round === rounds - 1;
  // Comeback help: in a multi-player match, a player trailing the leader by
  // a wide margin from round 6 aims at a wider arc.
  const thresholdFor = (id) => {
    if (players.length < 2 || round < 5) return threshold();
    const top = Math.max(...players.map(player => scores[player] ?? 0));
    return top - (scores[id] ?? 0) >= 150 ? threshold() * 1.45 : threshold();
  };
  const targetMaterial = new THREE.MeshBasicMaterial({ color: 0xf5bd68 });
  const perfectMaterial = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
  let targetArc = null, perfectArc = null;
  let drawnThreshold = null;
  const drawTarget = () => {
    const turn = players.find(id => !struck.includes(id)) ?? 'local';
    const width = thresholdFor(turn);
    if (targetArc && drawnThreshold === width) {
      // The arc only drifted: rotate it instead of rebuilding geometry.
      targetArc.rotation.z = targetAngle - width;
      perfectArc.rotation.z = targetAngle - width * 0.35;
      return;
    }
    drawnThreshold = width;
    if (targetArc) {
      group.remove(targetArc);
      targetArc.geometry.dispose();
      group.remove(perfectArc);
      perfectArc.geometry.dispose();
    }
    targetArc = new THREE.Mesh(
      new THREE.TorusGeometry(ringRadius, 0.055, 8, 24, width * 2), targetMaterial);
    targetArc.position.copy(ring.position);
    targetArc.rotation.z = targetAngle - width;
    group.add(targetArc);
    // The bright core of the arc is the perfect zone, worth a bonus.
    perfectArc = new THREE.Mesh(
      new THREE.TorusGeometry(ringRadius, 0.075, 8, 16, width * 0.7),
      perfectMaterial);
    perfectArc.position.copy(ring.position);
    perfectArc.rotation.z = targetAngle - width * 0.35;
    group.add(perfectArc);
  };
  drawTarget();
  const cometMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const comet = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), cometMaterial);
  group.add(comet);
  const cometGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    map: canvasTexture(128, 128, (ctx, w, h) => {
      const gradient = ctx.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
      gradient.addColorStop(0, 'rgba(255,255,255,0.95)');
      gradient.addColorStop(0.35, 'rgba(125,211,252,0.55)');
      gradient.addColorStop(1, 'rgba(167,139,250,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
    })
  }));
  cometGlow.scale.setScalar(0.52);
  group.add(cometGlow);
  const trail = [];
  for (let i = 0; i < 6; i++) {
    const ghost = new THREE.Mesh(new THREE.SphereGeometry(0.06 - i * 0.008, 10, 8),
      new THREE.MeshBasicMaterial({
        color: [0x7dd3fc, 0x818cf8, 0xa78bfa, 0xe879f9, 0xf472b6, 0xfb923c][i],
        transparent: true, opacity: 0.6 - i * 0.08, depthWrite: false
      }));
    group.add(ghost);
    trail.push(ghost);
  }
  const feverSign = new THREE.Sprite(new THREE.SpriteMaterial({
    transparent: true, depthWrite: false,
    map: canvasTexture(512, 128, (ctx, w, h) => {
      ctx.textAlign = 'center';
      ctx.font = 'bold 76px sans-serif';
      ctx.shadowColor = '#f472b6';
      ctx.shadowBlur = 26;
      ctx.fillStyle = '#ffd166';
      ctx.fillText('FEVER ×2', w / 2, h / 2 + 28);
    })
  }));
  feverSign.scale.set(1.5, 0.375, 1);
  feverSign.position.set(x + game.x, 2.92, z + game.z + 0.2);
  feverSign.visible = false;
  group.add(feverSign);
  // A short spark burst where a strike lands.
  const burstCount = 48;
  const burstPositions = new Float32Array(burstCount * 3);
  const burstVelocities = new Float32Array(burstCount * 3);
  const burstGeometry = new THREE.BufferGeometry();
  burstGeometry.setAttribute('position', new THREE.BufferAttribute(burstPositions, 3));
  const burstMaterial = new THREE.PointsMaterial({
    color: 0xffd166, size: 0.045, transparent: true, opacity: 0, depthWrite: false,
    map: canvasTexture(64, 64, (ctx, w, h) => {
      const gradient = ctx.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
    })
  });
  const burst = new THREE.Points(burstGeometry, burstMaterial);
  burst.frustumCulled = false;
  group.add(burst);
  let burstLife = 0;
  const spawnBurst = (atAngle, color, power) => {
    const originX = x + game.x + Math.cos(atAngle) * ringRadius;
    const originY = boardY + Math.sin(atAngle) * ringRadius;
    for (let i = 0; i < burstCount; i++) {
      burstPositions[i * 3] = originX;
      burstPositions[i * 3 + 1] = originY;
      burstPositions[i * 3 + 2] = z + game.z + 0.22;
      const direction = i * 2.399, velocity = power * (0.35 + (i * 37 % 100) / 100);
      burstVelocities[i * 3] = Math.cos(direction) * velocity;
      burstVelocities[i * 3 + 1] = Math.sin(direction) * velocity;
      burstVelocities[i * 3 + 2] = ((i * 53 % 100) / 100 - 0.5) * 0.4;
    }
    burstGeometry.attributes.position.needsUpdate = true;
    burstMaterial.color.setHex(color);
    burstLife = 0.7;
  };
  const lampMaterials = [];
  for (let i = 0; i < rounds; i++) {
    const lampMaterial = new THREE.MeshBasicMaterial({ color: 0x3a4a56 });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), lampMaterial);
    lamp.position.set(x + game.x - 1.02 + i * 0.227, 0.52, z + game.z + 0.14);
    group.add(lamp);
    lampMaterials.push(lampMaterial);
  }
  const buttonMaterial = new THREE.MeshBasicMaterial({ color: 0x76c98b });
  box(game.x, 0.72, game.z + 0.45, 0.42, 0.16, 0.42, buttonMaterial);
  const paintLamps = () => {
    const own = results[selfId()] ?? [];
    lampMaterials.forEach((lamp, i) => lamp.color.setHex(
      own[i] === 'perfect' ? 0xffd166
        : own[i] === true ? 0x76c98b
          : own[i] === 'graze' ? 0xfb923c : own[i] === false ? 0xe15a5a : 0x3a4a56));
  };
  const newTarget = () => {
    baseTargetAngle = (round * 2.399 + 1.1) % (Math.PI * 2);
    targetAngle = baseTargetAngle;
    drawTarget();
  };
  const publish = () => {
    if (!versus || !connected() || !isHost()) return;
    hooks.emit('multiplayer:send', 'ai-test-meteor:state', {
      state, round, targetAngle, baseTargetAngle, matchTime, angle,
      players, scores, streaks, struck, results, winner
    });
  };
  const startGame = (versusGame) => {
    versus = versusGame;
    players = versus ? [...new Set([selfId(), ...mp().members()])] : ['local'];
    // Reserve the AI seat before the first turn; visibility only controls its in-world update.
    if (ai()?.isEnabled?.() === true && ai()?.isAuto?.() === true)
      players.push(AI_ID);
    scores = Object.fromEntries(players.map(id => [id, 0]));
    streaks = Object.fromEntries(players.map(id => [id, 0]));
    results = Object.fromEntries(players.map(id => [id, []]));
    struck = [];
    winner = null;
    reaction = reactionEmote = null;
    reactionTime = reactionEmoteTime = 0;
    state = 'playing';
    round = 0;
    roundTime = 0;
    matchTime = 0;
    feedback = null;
    publishClock = 0;
    angle = -Math.PI / 2;
    paintLamps();
    drawRanking();
    buttonMaterial.color.setHex(0xf5bd68);
    newTarget();
    publish();
  };
  const advance = () => {
    round += 1;
    struck = [];
    roundTime = 0;
    if (round >= rounds) {
      state = 'finished';
      const top = Math.max(...players.map(id => scores[id] ?? 0));
      const leaders = players.filter(id => scores[id] === top);
      winner = leaders.length === 1 ? leaders[0] : 'draw';
      best = Math.max(best, scores[selfId()] ?? 0);
      if (players.includes(AI_ID)) {
        reaction = winner === AI_ID ? 'joy' : winner === 'draw' ? 'surprised' : 'sad';
        reactionEmote = winner === AI_ID ? 'cheer' : 'clap';
        reactionTime = 3.2;
        reactionEmoteTime = 1.35;
      }
      buttonMaterial.color.setHex(0x75d9e8);
    } else {
      newTarget();
    }
    paintLamps();
    drawRanking();
    publish();
  };
  const joinAI = id => {
    if (state !== 'playing' || players.includes(id)) return;
    players.push(id);
    scores[id] = 0;
    streaks[id] = 0;
    results[id] = [];
    drawRanking();
    publish();
  };
  const leaveAI = id => {
    if (!players.includes(id)) return;
    players = players.filter(player => player !== id);
    struck = struck.filter(player => player !== id);
    delete scores[id];
    delete streaks[id];
    delete results[id];
    drawRanking();
    if (state === 'playing' && struck.length >= players.length) advance();
    else publish();
  };
  const judge = (id, atAngle) => {
    if (state !== 'playing' || !players.includes(id) || struck.includes(id) || currentTurn() !== id) return;
    const difference = Math.abs(Math.atan2(
      Math.sin(atAngle - targetAngle), Math.cos(atAngle - targetAngle)));
    const width = thresholdFor(id);
    const hit = difference <= width;
    const perfect = difference <= width * 0.35;
    // A near miss grazes: a few points, and the streak survives.
    const graze = !hit && difference <= width * 1.6;
    let points = 0;
    if (hit) {
      streaks[id] += 1;
      points = Math.round(100 * (1 - difference / width)) +
        (streaks[id] - 1) * 15 + (perfect ? 50 : 0);
    } else if (graze) {
      points = 10;
    } else {
      streaks[id] = 0;
    }
    if (fever()) points *= 2;
    scores[id] += points;
    results[id][round] = perfect ? 'perfect' : hit ? true : graze ? 'graze' : false;
    if (id === selfId())
      feedback = { kind: perfect ? 'perfect' : hit ? 'hit' : graze ? 'graze' : 'miss',
        points, fever: fever() };
    if (hit || graze)
      spawnBurst(atAngle, perfect ? 0xffd166 : hit ? 0x9be7a8 : 0xfb923c,
        perfect ? 1.5 : hit ? 1.1 : 0.7);
    if (id === AI_ID) {
      reaction = hit ? 'joy' : 'sad';
      reactionTime = 1.1;
      reactionEmote = null;
      reactionEmoteTime = 0;
    }
    struck.push(id);
    roundTime = 0;
    if (id === selfId()) {
      cometMaterial.color.setHex(
        perfect ? 0xffd166 : hit ? 0x9be7a8 : graze ? 0xfb923c : 0xff8a8a);
      flash = 0.45;
      paintLamps();
    }
    drawRanking();
    if (struck.length >= players.length) advance();
    else publish();
  };
  const applyState = (data) => {
    if (!data || !Array.isArray(data.players) || !data.scores) return;
    const previousResults = (results[selfId()] ?? []).filter(value => value !== undefined && value !== null).length;
    const previousScore = scores[selfId()] ?? 0;
    versus = true;
    state = data.state;
    round = data.round;
    targetAngle = data.targetAngle;
    baseTargetAngle = data.baseTargetAngle ?? data.targetAngle;
    if (Number.isFinite(data.matchTime)) matchTime = data.matchTime;
    players = data.players;
    scores = data.scores;
    streaks = data.streaks ?? {};
    struck = data.struck ?? [];
    results = data.results ?? {};
    winner = data.winner ?? null;
    const drift = Math.abs(Math.atan2(Math.sin(data.angle - angle), Math.cos(data.angle - angle)));
    if (drift > 0.35) angle = data.angle;
    const ownResults = results[selfId()] ?? [];
    if (ownResults.filter(value => value !== undefined && value !== null).length > previousResults) {
      const latest = ownResults[ownResults.length - 1];
      feedback = { kind: latest === 'perfect' ? 'perfect' : latest === true ? 'hit'
        : latest === 'graze' ? 'graze' : 'miss',
        points: (scores[selfId()] ?? 0) - previousScore,
        fever: ownResults.length === 5 || ownResults.length === rounds };
      if (latest) spawnBurst(angle,
        latest === 'perfect' ? 0xffd166 : latest === true ? 0x9be7a8 : 0xfb923c, 1.1);
      paintLamps();
    }
    if (state === 'finished') best = Math.max(best, scores[selfId()] ?? 0);
    buttonMaterial.color.setHex(state === 'playing' ? 0xf5bd68 : 0x75d9e8);
    drawTarget();
    paintLamps();
    drawRanking();
  };
  hooks.on('multiplayer:event', (name, data, { id }) => {
    if (!connected()) return;
    if (isHost()) {
      if (!mp().members().includes(id)) return;
      if (name === 'ai-test-meteor:start' && state !== 'playing') startGame(true);
      if (name === 'ai-test-meteor:strike' && data?.round === round &&
        Number.isFinite(data.angle)) judge(id, data.angle);
    } else if (id === mp().hostId() && name === 'ai-test-meteor:state') {
      applyState(data);
    }
  });
  const leader = () => players.reduce((top, id) =>
    (scores[id] ?? 0) > (scores[top] ?? 0) ? id : top, players[0]);
  const label = (id) => id === 'draw' ? text('meteor.draw')
    : id === AI_ID ? ai()?.participant?.()?.name ?? text('meteor.metai')
      : mp()?.memberLabel?.(id) ?? id;
  // Players take turns in their match order. A player who has struck is skipped.
  const currentTurn = () => players.find(id => !struck.includes(id)) ?? null;
  const turnName = () => {
    const id = currentTurn();
    return id === selfId() ? 'あなたのターン' : id ? `${label(id)}のターン` : '';
  };
  const drawRanking = () => {
    const rows = state === 'idle' ? [] : [...players]
      .sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0) || label(a).localeCompare(label(b)))
      .slice(0, 5);
    const signature = [state, state === 'playing' ? currentTurn() : '',
      ...rows.flatMap(id => [id, scores[id] ?? 0, streaks[id] ?? 0])].join('|');
    if (signature === rankingSignature) return;
    rankingSignature = signature;
    const ctx = rankingContext;
    ctx.clearRect(0, 0, 512, 768);
    ctx.fillStyle = '#101d2b';
    ctx.fillRect(0, 0, 512, 768);
    ctx.strokeStyle = '#75d9e8';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, 492, 748);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9be7f2';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(text('meteor.rankingTitle'), 256, 70, 450);
    ctx.strokeStyle = '#426477';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(38, 98); ctx.lineTo(474, 98); ctx.stroke();
    if (!rows.length) {
      ctx.fillStyle = '#9aafbd';
      ctx.font = '26px sans-serif';
      ctx.fillText(text('meteor.rankingEmpty'), 256, 390, 420);
    }
    rows.forEach((id, index) => {
      const y = 166 + index * 112;
      ctx.fillStyle = index === 0 ? '#ffd166' : index === 1 ? '#d7e2e8' : index === 2 ? '#d99a70' : '#7894a5';
      ctx.font = 'bold 38px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(String(index + 1).padStart(2, '0'), 38, y, 70);
      ctx.fillStyle = '#edf6fa';
      ctx.font = 'bold 27px sans-serif';
      const playerName = id === 'local' ? text('meteor.you') : label(id);
      ctx.fillText(`${state === 'playing' && currentTurn() === id ? '▶ ' : ''}${playerName}` +
        `${(streaks[id] ?? 0) >= 2 ? ` 🔥${streaks[id]}` : ''}`, 118, y - 4, 340);
      ctx.fillStyle = '#9be7f2';
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(String(scores[id] ?? 0), 470, y + 36, 330);
      if (index < rows.length - 1) {
        ctx.strokeStyle = '#263e50';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(36, y + 57); ctx.lineTo(476, y + 57); ctx.stroke();
      }
    });
    rankingTexture.needsUpdate = true;
  };
  drawRanking();
  // MetAI joins through the same ai-game contract used by the other sample games.
  host.registries.register('ai-game', 'ai-test-meteor', {
    active: () => (state === 'playing' || reactionTime > 0) && group.visible && isHost() &&
      ai()?.isEnabled?.() === true && ai()?.isAuto?.() === true,
    paused: () => false,
    update: (body, order, dt, { people = [] } = {}) => {
      if (state === 'playing') joinAI(AI_ID);
      const action = {};
      if (ai()?.isFaceEnabled?.() !== false && reactionTime > 0 && reaction)
        action.expression = reaction;
      if (reactionEmote && reactionEmoteTime > 0) action.id = reactionEmote;
      reactionTime = Math.max(0, reactionTime - dt);
      reactionEmoteTime = Math.max(0, reactionEmoteTime - dt);
      if (!reactionEmoteTime) reactionEmote = null;
      return {
        goal: { x: x + game.x, z: z + game.z + 1.55 },
        reach: 0.55,
        face: { x: x + game.x, z: z + game.z },
        friend: people[0],
        order: currentTurn() === AI_ID ? 'follow' : 'wait',
        action
      };
    },
    world: () => ({
      boxes: () => [...partitions, ...colliders],
      bounds: { minX: x - 6, maxX: x + 18, minZ: z - 42, maxZ: z + 6 }
    }),
    leave: leaveAI
  });
  const feedbackText = () => {
    const parts = [];
    if (state === 'playing' && fever()) parts.push('FEVER×2');
    if (feedback) parts.push(text('meteor.feedback.' + feedback.kind,
      { points: feedback.points }));
    return parts.length ? ' · ' + parts.join(' · ') : '';
  };
  exhibit('ai-test-meteor-strike', () => ({
    target: { x: x + game.x, z: z + game.z + 1.45 }, reach: 0.75,
    name: (state === 'playing'
      ? (versus || players.includes(AI_ID))
        ? `${text('meteor.versus', {
          round: round + 1, score: scores[selfId()] ?? 0,
          leader: label(leader()), leaderScore: scores[leader()] ?? 0
        })} · ${turnName()}`
        : text('meteor.playing', {
          round: round + 1, score: scores.local, streak: streaks.local
        })
      : state === 'finished'
        ? (versus || players.includes(AI_ID))
          ? text('meteor.versusFinished', {
            score: scores[selfId()] ?? 0, winner: label(winner)
          })
          : text('meteor.finished', { score: scores.local, best })
        : connected()
          ? text('meteor.versusIdle', { players: mp().members().length + 1 })
          : text('meteor.idle', { best })) + feedbackText(),
    verb: state === 'playing' && currentTurn() !== selfId()
      ? (currentTurn() === AI_ID ? 'MetAIのターン' : `${label(currentTurn())}のターン`)
      : text(state === 'playing' ? 'meteor.strike'
        : connected() ? 'meteor.startVersus'
          : state === 'finished' ? 'meteor.again' : 'meteor.start'),
    run: () => {
      if (state === 'playing') {
        if (currentTurn() !== selfId()) return;
        if (versus && connected() && !isHost()) {
          if (!struck.includes(selfId())) {
            struck.push(selfId());
            hooks.emit('multiplayer:send', 'ai-test-meteor:strike', { round, angle });
          }
        } else {
          judge(selfId(), angle);
        }
      } else if (connected()) {
        if (isHost()) startGame(true);
        else hooks.emit('multiplayer:send', 'ai-test-meteor:start', {});
      } else {
        startGame(false);
      }
    }
  }));
  const gamePosition = { x: x + game.x, z: z + game.z };
  const meteorActive = () => group.visible && (state === 'playing' || isNearby(gamePosition)) ||
    (versus && (!connected() || (isHost() && state === 'playing')));
  hooks.on('frame', dt => {
    // A disconnected match must not block the next local game.
    if (versus && !connected()) {
      versus = false;
      state = 'idle';
      players = ['local'];
      scores = { local: 0 };
      streaks = { local: 0 };
      results = { local: [] };
      struck = [];
      winner = null;
      round = 0;
      roundTime = 0;
      buttonMaterial.color.setHex(0x76c98b);
      paintLamps();
      drawTarget();
      drawRanking();
    }
    if (state === 'playing' && (!versus || isHost()) && players.includes(AI_ID) &&
      (!group.visible || ai()?.isEnabled?.() !== true || ai()?.isAuto?.() !== true)) leaveAI(AI_ID);
    // Keep the host's match clock running even outside the gallery.
    if (!group.visible && !(versus && connected() && isHost() && state === 'playing')) return;
    if (state === 'playing') {
      matchTime += dt;
      // From round 3 the target drifts back and forth, wider each phase.
      const drift = round < 2 ? 0 : round < 6 ? 0.18 : 0.3;
      targetAngle = baseTargetAngle + Math.sin(matchTime * 0.7) * drift;
      if (group.visible) drawTarget();
    }
    // From round 3 the comet also pulses faster and slower as it orbits.
    const currentSpeed = state === 'playing'
      ? speed() * (round >= 2 ? 1 + 0.3 * Math.sin(matchTime * 1.3) : 1) : 0.45;
    angle += dt * currentSpeed;
    // The game clock owns AI strikes so they do not depend on companion update timing.
    if (state === 'playing' && isHost() && currentTurn() === AI_ID &&
      group.visible && ai()?.isEnabled?.() === true && ai()?.isAuto?.() === true) {
      if (aiTurnRound !== round) {
        aiTurnRound = round;
        aiTurnElapsed = 0;
      }
      aiTurnElapsed += dt;
      const bias = Math.sin((round + 1) * 2.17) * 1.04;
      const desired = targetAngle + thresholdFor(AI_ID) * bias;
      const difference = Math.abs(Math.atan2(
        Math.sin(angle - desired), Math.cos(angle - desired)));
      // Circular distance works in either orbit direction and across 0/2π.
      const window = Math.max(Math.abs(currentSpeed) * Math.max(0, dt) * 1.5, 0.035);
      if (aiTurnElapsed >= 0.25 && difference <= window)
        judge(AI_ID, angle);
    } else if (currentTurn() !== AI_ID) {
      aiTurnRound = -1;
      aiTurnElapsed = 0;
    }
    if (flash > 0) {
      flash -= dt;
      if (flash <= 0) cometMaterial.color.setHex(0xffffff);
    }
    if (state === 'playing' && isHost() && ((versus && connected()) || players.includes(AI_ID))) {
      // Departed guests must not hold up the remaining players.
      const active = new Set([selfId(), ...(versus ? mp()?.members?.() ?? [] : [])]);
      if (players.includes(AI_ID)) active.add(AI_ID);
      const remaining = players.filter(id => active.has(id));
      if (remaining.length !== players.length) {
        players = remaining;
        struck = struck.filter(id => active.has(id));
        if (struck.length >= players.length) {
          advance();
          return;
        }
        publish();
      }
      roundTime += dt;
      publishClock += dt;
      if (publishClock >= 0.25) {
        publishClock = 0;
        publish();
      }
      // Each turn gets up to two comet laps. A missed turn passes to the next player.
      if (roundTime > Math.PI * 4 / Math.abs(speed())) {
        const id = currentTurn();
        if (id) {
          streaks[id] = 0;
          results[id][round] = false;
          struck.push(id);
        }
        roundTime = 0;
        drawRanking();
        if (struck.length >= players.length) advance();
        else publish();
      }
    }
    if (!group.visible) return;
    comet.position.set(x + game.x + Math.cos(angle) * ringRadius,
      boardY + Math.sin(angle) * ringRadius, z + game.z + 0.18);
    comet.scale.setScalar(1 + Math.max(flash, 0) * 0.9);
    cometGlow.position.copy(comet.position);
    cometGlow.material.color.copy(cometMaterial.color);
    const turnStreak = streaks[currentTurn()] ?? 0;
    cometGlow.scale.setScalar(0.52 + Math.max(flash, 0) * 0.7 +
      Math.min(turnStreak, 5) * 0.06);
    trail.forEach((ghost, i) => {
      const behind = angle - Math.sign(currentSpeed) * (i + 1) * 0.09;
      ghost.position.set(x + game.x + Math.cos(behind) * ringRadius,
        boardY + Math.sin(behind) * ringRadius, z + game.z + 0.16);
    });
    feverSign.visible = state === 'playing' && fever();
    if (feverSign.visible) {
      const feverPulse = 1 + Math.sin(matchTime * 6) * 0.06;
      feverSign.scale.set(1.5 * feverPulse, 0.375 * feverPulse, 1);
    }
    if (state === 'playing' && fever())
      targetMaterial.color.setHSL(0.92, 0.85, 0.58 + Math.sin(matchTime * 8) * 0.14);
    else
      targetMaterial.color.setHex(state === 'playing' ? 0xf5bd68 : 0x8a7648);
    if (burstLife > 0) {
      burstLife -= dt;
      for (let i = 0; i < burstCount; i++) {
        burstPositions[i * 3] += burstVelocities[i * 3] * dt;
        burstPositions[i * 3 + 1] += burstVelocities[i * 3 + 1] * dt;
        burstPositions[i * 3 + 2] += burstVelocities[i * 3 + 2] * dt;
        burstVelocities[i * 3 + 1] -= 1.6 * dt;
      }
      burstGeometry.attributes.position.needsUpdate = true;
      burstMaterial.opacity = Math.max(burstLife, 0) / 0.7;
    } else if (burstMaterial.opacity) {
      burstMaterial.opacity = 0;
    }
  }, { active: meteorActive });
  nameplate(game.x, 0.34, game.z + 0.87);
}
