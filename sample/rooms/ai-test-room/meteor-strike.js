import * as THREE from 'three';
import { roomPoint } from './layout.js';
import { AI_ID, MeteorMatch, ROUNDS } from './meteor-match.js';

export function installMeteorStrike({ x, z, group, box, material, canvasTexture, exhibit, hooks, text, wood, wall, trim, colliders, partitions, host, nameplate, entities, isNearby = () => true }) {
  // B: a meteor timing game in the north-west corner. One button starts a
  // ten-round game and strikes each round: stop the comet inside the golden
  // arc to score, with accuracy points, a streak bonus, a shrinking target
  // and a faster comet every round. Ten lamps record hits and misses.
  // In a multiplayer room everyone takes turns instead, and the highest score
  // after ten rounds wins. MeteorMatch holds the rules and context.entities
  // shares its state; this file draws that state.
  // Rounds 5 and 10 are fever rounds worth double points, the target starts
  // drifting and the comet pulses in speed from round 3, a near miss still
  // grazes for a few points without breaking the streak, and a player who
  // falls far behind in versus gets a wider target to come back with.
  const game = roomPoint('B', -3.6, -4.35);
  const boardY = 1.62, ringRadius = 0.78;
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
  const connected = () => mp()?.isConnected?.() === true;
  // The Host's companion takes part.
  const isHost = () => !connected() || mp().isHost();
  const aiReady = () => group.visible && isHost() &&
    ai()?.isEnabled?.() === true && ai()?.isAuto?.() === true;
  const match = new MeteorMatch();
  const playing = () => match.state.phase === 'playing';
  const hostsAI = () => playing() && isHost() && match.state.players.includes(AI_ID);
  let best = 0, flash = 0, feedback = null;
  let reaction = null, reactionTime = 0, reactionEmote = null, reactionEmoteTime = 0;
  // The rules advance in fixed steps. This clock follows them smoothly, and a strike reports the time it shows.
  let clock = 0, idleAngle = 0;
  const follow = dt => {
    const behind = match.world.time - clock - dt;
    clock = Math.abs(behind) > 0.25 ? match.world.time : clock + dt + behind * Math.min(1, dt * 4);
  };
  const targetMaterial = new THREE.MeshBasicMaterial({ color: 0xf5bd68 });
  const perfectMaterial = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
  let targetArc = null, perfectArc = null;
  let drawnThreshold = null;
  const drawTarget = () => {
    const width = match.widthFor(match.turn), targetAngle = match.targetAt(clock);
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
  for (let i = 0; i < ROUNDS; i++) {
    const lampMaterial = new THREE.MeshBasicMaterial({ color: 0x3a4a56 });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), lampMaterial);
    lamp.position.set(x + game.x - 1.02 + i * 0.227, 0.52, z + game.z + 0.14);
    group.add(lamp);
    lampMaterials.push(lampMaterial);
  }
  const buttonMaterial = new THREE.MeshBasicMaterial({ color: 0x76c98b });
  box(game.x, 0.72, game.z + 0.45, 0.42, 0.16, 0.42, buttonMaterial);
  const LAMP_COLORS = { perfect: 0xffd166, hit: 0x76c98b, graze: 0xfb923c, miss: 0xe15a5a };
  const paintLamps = () => {
    const own = match.state.results[entities.selfId] ?? {};
    lampMaterials.forEach((lamp, i) => lamp.color.setHex(LAMP_COLORS[own[i]] ?? 0x3a4a56));
  };
  const react = (expression, seconds, emote = null) => {
    reaction = expression;
    reactionTime = seconds;
    reactionEmote = emote;
    reactionEmoteTime = emote ? 1.35 : 0;
  };
  const showStrike = ({ id, kind, points, fever, angle }) => {
    if (kind !== 'miss')
      spawnBurst(angle, kind === 'perfect' ? 0xffd166 : kind === 'hit' ? 0x9be7a8 : 0xfb923c,
        kind === 'perfect' ? 1.5 : kind === 'hit' ? 1.1 : 0.7);
    if (id === AI_ID) react(kind === 'miss' || kind === 'graze' ? 'sad' : 'joy', 1.1);
    if (id !== entities.selfId) return;
    feedback = { kind, points, fever };
    cometMaterial.color.setHex({ perfect: 0xffd166, hit: 0x9be7a8, graze: 0xfb923c, miss: 0xff8a8a }[kind]);
    flash = 0.45;
  };
  let seenStrike = 0, seenPhase = 'idle';
  const refresh = () => {
    const { phase, last, players, scores, winner } = match.state;
    if (last && last.n !== seenStrike) {
      seenStrike = last.n;
      // A player who has just joined does not replay an old strike.
      if (match.world.time - last.at < 2) showStrike(last);
    }
    if (phase === 'playing' && !last) feedback = null;
    if (phase !== seenPhase && phase === 'finished') {
      best = Math.max(best, scores[entities.selfId] ?? 0);
      if (players.includes(AI_ID))
        react(winner === AI_ID ? 'joy' : winner === 'draw' ? 'surprised' : 'sad', 3.2, winner === AI_ID ? 'cheer' : 'clap');
    }
    seenPhase = phase;
    buttonMaterial.color.setHex(phase === 'playing' ? 0xf5bd68 : phase === 'finished' ? 0x75d9e8 : 0x76c98b);
    paintLamps();
    drawRanking();
  };
  const leader = () => {
    const { players, scores } = match.state;
    return players.reduce((top, id) => scores[id] > scores[top] ? id : top, players[0]);
  };
  const label = id => id === 'draw' ? text('meteor.draw')
    : id === entities.selfId ? text('meteor.you')
      : id === AI_ID ? ai()?.participant?.()?.name ?? text('meteor.metai')
        : mp()?.memberLabel?.(id) ?? id;
  const turnName = () => match.turn === entities.selfId ? 'あなたのターン' : `${label(match.turn)}のターン`;
  const drawRanking = () => {
    const { phase, players, scores, streaks } = match.state;
    const rows = phase === 'idle' ? [] : [...players]
      .sort((a, b) => scores[b] - scores[a] || label(a).localeCompare(label(b)))
      .slice(0, 5);
    const signature = [phase, match.turn, ...rows.flatMap(id => [id, scores[id], streaks[id]])].join('|');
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
      ctx.fillText(`${match.turn === id ? '▶ ' : ''}${label(id)}` +
        `${streaks[id] >= 2 ? ` 🔥${streaks[id]}` : ''}`, 118, y - 4, 340);
      ctx.fillStyle = '#9be7f2';
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(String(scores[id]), 470, y + 36, 330);
      if (index < rows.length - 1) {
        ctx.strokeStyle = '#263e50';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(36, y + 57); ctx.lineTo(476, y + 57); ctx.stroke();
      }
    });
    rankingTexture.needsUpdate = true;
  };
  entities.place('ai-test-room.meteor', match, {
    position: { x: x + game.x, y: 0, z: z + game.z + 1.45 }, prompts: false, onChange: refresh
  });
  refresh();
  drawTarget();
  // MetAI joins through the same ai-game contract used by the other sample games.
  host.registries.register('ai-game', 'ai-test-meteor', {
    active: () => (playing() || reactionTime > 0) && aiReady(),
    paused: () => false,
    update: (body, order, dt, { people = [] } = {}) => {
      if (playing() && !match.state.players.includes(AI_ID)) entities.perform(match, 'seatAI', true);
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
        order: match.turn === AI_ID ? 'follow' : 'wait',
        action
      };
    },
    world: () => ({
      boxes: () => [...partitions, ...colliders],
      bounds: { minX: x - 6, maxX: x + 18, minZ: z - 42, maxZ: z + 6 }
    }),
    leave: () => { if (playing()) entities.perform(match, 'seatAI', false); }
  });
  const feedbackText = () => {
    const parts = [];
    if (match.fever) parts.push('FEVER×2');
    if (feedback) parts.push(text('meteor.feedback.' + feedback.kind,
      { points: feedback.points }));
    return parts.length ? ' · ' + parts.join(' · ') : '';
  };
  const status = () => {
    const { phase, round, players, scores, streaks, winner } = match.state;
    const score = scores[entities.selfId] ?? 0, versus = players.length > 1;
    if (phase === 'playing') return versus
      ? `${text('meteor.versus', { round: round + 1, score, leader: label(leader()), leaderScore: scores[leader()] })} · ${turnName()}`
      : text('meteor.playing', { round: round + 1, score, streak: streaks[entities.selfId] ?? 0 });
    if (phase === 'finished') return versus
      ? text('meteor.versusFinished', { score, winner: label(winner) })
      : text('meteor.finished', { score, best });
    return connected() ? text('meteor.versusIdle', { players: mp().members().length + 1 }) : text('meteor.idle', { best });
  };
  exhibit('ai-test-meteor-strike', () => ({
    target: { x: x + game.x, z: z + game.z + 1.45 }, reach: 0.75,
    name: status() + feedbackText(),
    verb: playing() ? match.turn === entities.selfId ? text('meteor.strike') : turnName()
      : text(connected() ? 'meteor.startVersus' : match.state.phase === 'finished' ? 'meteor.again' : 'meteor.start'),
    run: () => {
      if (!playing()) entities.perform(match, 'start', { ai: aiReady() });
      else if (match.turn === entities.selfId) entities.perform(match, 'strike', { round: match.state.round, at: clock });
    }
  }));
  const gamePosition = { x: x + game.x, z: z + game.z };
  hooks.on('frame', dt => {
    follow(dt);
    if (hostsAI() && !aiReady()) entities.perform(match, 'seatAI', false);
    if (!group.visible) return;
    if (playing()) drawTarget();
    else idleAngle += dt * 0.45;
    const angle = playing() ? match.cometAt(clock) : idleAngle;
    const matchTime = clock - match.state.startedAt;
    if (flash > 0) {
      flash -= dt;
      if (flash <= 0) cometMaterial.color.setHex(0xffffff);
    }
    comet.position.set(x + game.x + Math.cos(angle) * ringRadius,
      boardY + Math.sin(angle) * ringRadius, z + game.z + 0.18);
    comet.scale.setScalar(1 + Math.max(flash, 0) * 0.9);
    cometGlow.position.copy(comet.position);
    cometGlow.material.color.copy(cometMaterial.color);
    const turnStreak = match.state.streaks[match.turn] ?? 0;
    cometGlow.scale.setScalar(0.52 + Math.max(flash, 0) * 0.7 +
      Math.min(turnStreak, 5) * 0.06);
    trail.forEach((ghost, i) => {
      const behind = angle - (playing() ? match.direction : 1) * (i + 1) * 0.09;
      ghost.position.set(x + game.x + Math.cos(behind) * ringRadius,
        boardY + Math.sin(behind) * ringRadius, z + game.z + 0.16);
    });
    feverSign.visible = match.fever;
    if (feverSign.visible) {
      const feverPulse = 1 + Math.sin(matchTime * 6) * 0.06;
      feverSign.scale.set(1.5 * feverPulse, 0.375 * feverPulse, 1);
    }
    if (match.fever)
      targetMaterial.color.setHSL(0.92, 0.85, 0.58 + Math.sin(matchTime * 8) * 0.14);
    else
      targetMaterial.color.setHex(playing() ? 0xf5bd68 : 0x8a7648);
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
  }, { active: () => hostsAI() || (group.visible && (playing() || isNearby(gamePosition))) });
  nameplate(game.x, 0.34, game.z + 0.87);
}
