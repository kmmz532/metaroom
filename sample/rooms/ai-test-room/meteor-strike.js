import * as THREE from 'three';
import { roomPoint } from './layout.js';

export function installMeteorStrike({ x, z, group, box, material, canvasTexture, exhibit, hooks, text, wood, wall, trim, colliders, partitions, host, nameplate }) {
  // B: a meteor timing game in the north-west corner. One button starts a
  // ten-round game and strikes each round: stop the comet inside the golden
  // arc to score, with accuracy points, a streak bonus, a shrinking target
  // and a faster comet every round. Ten lamps record hits and misses.
  // Connected to a multiplayer room it becomes a versus game instead: the
  // host runs the rounds, everyone strikes once per round, and the highest
  // score after ten rounds wins. Guests send their strike angle to the host,
  // who judges it and broadcasts the scoreboard.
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
  box(game.x, 0.32, game.z + 0.45, 2.2, 0.64, 0.8, wood);
  colliders.push({ minX: x + game.x - 1.35, maxX: x + game.x + 1.35,
    minZ: z + game.z - 0.1, maxZ: z + game.z + 0.85, topY: 2.68 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(ringRadius, 0.025, 8, 72), trim);
  ring.position.set(x + game.x, boardY, z + game.z + 0.14);
  group.add(ring);
  for (let i = 0; i < 24; i++) {
    const star = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 5),
      new THREE.MeshBasicMaterial({ color: 0xcfe8ff }));
    const starAngle = i * 2.399, radius = 0.25 + (i * 37 % 100) / 100 * 0.85;
    star.position.set(x + game.x + Math.cos(starAngle) * radius,
      boardY + Math.sin(starAngle) * radius * 0.82, z + game.z + 0.12);
    group.add(star);
  }
  const mp = () => host.plugins.get('multiplayer');
  const ai = () => host.plugins.get('ai-companion');
  const AI_ID = 'ai-companion';
  const connected = () => mp()?.isConnected?.() === true;
  const selfId = () => versus ? (mp()?.selfId?.() ?? 'local') : 'local';
  const isHost = () => !connected() || mp().isHost();
  let state = 'idle', versus = false, round = 0, best = 0;
  let angle = 0, targetAngle = Math.PI / 2, flash = 0, roundTime = 0, publishClock = 0;
  let reaction = null, reactionTime = 0, reactionEmote = null, reactionEmoteTime = 0;
  let players = ['local'], scores = { local: 0 }, streaks = { local: 0 };
  let struck = [], results = { local: [] }, winner = null;
  const threshold = () => Math.max(0.34 - round * 0.018, 0.17);
  const speed = () => (1.55 + round * 0.24) * (round % 2 ? -1 : 1);
  const targetMaterial = new THREE.MeshBasicMaterial({ color: 0xf5bd68 });
  const perfectMaterial = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
  let targetArc = null, perfectArc = null;
  let drawnTargetAngle = null, drawnThreshold = null;
  const drawTarget = () => {
    const width = threshold();
    if (drawnTargetAngle === targetAngle && drawnThreshold === width) return;
    drawnTargetAngle = targetAngle;
    drawnThreshold = width;
    if (targetArc) {
      group.remove(targetArc);
      targetArc.geometry.dispose();
      group.remove(perfectArc);
      perfectArc.geometry.dispose();
    }
    targetArc = new THREE.Mesh(
      new THREE.TorusGeometry(ringRadius, 0.055, 8, 24, threshold() * 2), targetMaterial);
    targetArc.position.copy(ring.position);
    targetArc.rotation.z = targetAngle - threshold();
    group.add(targetArc);
    // The bright core of the arc is the perfect zone, worth a bonus.
    perfectArc = new THREE.Mesh(
      new THREE.TorusGeometry(ringRadius, 0.075, 8, 16, threshold() * 0.7),
      perfectMaterial);
    perfectArc.position.copy(ring.position);
    perfectArc.rotation.z = targetAngle - threshold() * 0.35;
    group.add(perfectArc);
  };
  drawTarget();
  const cometMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const comet = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), cometMaterial);
  group.add(comet);
  const trail = [];
  for (let i = 0; i < 6; i++) {
    const ghost = new THREE.Mesh(new THREE.SphereGeometry(0.06 - i * 0.008, 10, 8),
      new THREE.MeshBasicMaterial({
        color: 0x75d9e8, transparent: true, opacity: 0.55 - i * 0.08, depthWrite: false
      }));
    group.add(ghost);
    trail.push(ghost);
  }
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
        : own[i] === true ? 0x76c98b : own[i] === false ? 0xe15a5a : 0x3a4a56));
  };
  const newTarget = () => {
    targetAngle = (round * 2.399 + 1.1) % (Math.PI * 2);
    drawTarget();
  };
  const publish = () => {
    if (!versus || !connected() || !isHost()) return;
    hooks.emit('multiplayer:send', 'ai-test-meteor:state', {
      state, round, targetAngle, angle, players, scores, streaks, struck, results, winner
    });
  };
  const startGame = (versusGame) => {
    versus = versusGame;
    players = versus ? [...new Set([selfId(), ...mp().members()])] : ['local'];
    if (group.visible && ai()?.isEnabled?.() === true && ai()?.isAuto?.() === true)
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
    const hit = difference <= threshold();
    const perfect = difference <= threshold() * 0.35;
    if (hit) {
      streaks[id] += 1;
      scores[id] += Math.round(100 * (1 - difference / threshold())) +
        (streaks[id] - 1) * 15 + (perfect ? 50 : 0);
    } else {
      streaks[id] = 0;
    }
    results[id][round] = perfect ? 'perfect' : hit;
    if (id === AI_ID) {
      reaction = hit ? 'joy' : 'sad';
      reactionTime = 1.1;
      reactionEmote = null;
      reactionEmoteTime = 0;
    }
    struck.push(id);
    roundTime = 0;
    if (id === selfId()) {
      cometMaterial.color.setHex(perfect ? 0xffd166 : hit ? 0x9be7a8 : 0xff8a8a);
      flash = 0.45;
      paintLamps();
    }
    drawRanking();
    if (struck.length >= players.length) advance();
    else publish();
  };
  const applyState = (data) => {
    if (!data || !Array.isArray(data.players) || !data.scores) return;
    versus = true;
    state = data.state;
    round = data.round;
    targetAngle = data.targetAngle;
    players = data.players;
    scores = data.scores;
    streaks = data.streaks ?? {};
    struck = data.struck ?? [];
    results = data.results ?? {};
    winner = data.winner ?? null;
    const drift = Math.abs(Math.atan2(Math.sin(data.angle - angle), Math.cos(data.angle - angle)));
    if (drift > 0.35) angle = data.angle;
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
    const signature = [state, state === 'playing' ? currentTurn() : '', ...rows.flatMap(id => [id, scores[id] ?? 0])].join('|');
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
      ctx.fillText(`${state === 'playing' && currentTurn() === id ? '▶ ' : ''}${playerName}`, 118, y - 4, 340);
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
      if (state === 'playing') {
        joinAI(AI_ID);
        if (currentTurn() === AI_ID) {
          const bias = Math.sin((round + 1) * 2.17) * 1.04;
          const desired = targetAngle + threshold() * bias;
          const direction = Math.sign(speed()) || 1;
          const travel = ((desired - angle) * direction % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
          if (travel <= Math.abs(speed()) * Math.max(0, dt) + 0.012)
            judge(AI_ID, angle);
        }
      }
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
  exhibit('ai-test-meteor-strike', () => ({
    target: { x: x + game.x, z: z + game.z + 1.45 }, reach: 0.75,
    name: state === 'playing'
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
          : text('meteor.idle', { best }),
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
    if (state === 'playing' && players.includes(AI_ID) &&
      (!group.visible || ai()?.isEnabled?.() !== true || ai()?.isAuto?.() !== true)) leaveAI(AI_ID);
    // Keep the host's match clock running even outside the gallery.
    if (!group.visible && !(versus && connected() && isHost() && state === 'playing')) return;
    const currentSpeed = state === 'playing' ? speed() : 0.45;
    angle += dt * currentSpeed;
    if (flash > 0) {
      flash -= dt;
      if (flash <= 0) cometMaterial.color.setHex(0xffffff);
    }
    if (state === 'playing' && isHost() && ((versus && connected()) || players.includes(AI_ID))) {
      // Departed guests must not hold up the remaining players.
      const active = new Set([selfId(), ...mp().members()]);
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
    trail.forEach((ghost, i) => {
      const behind = angle - Math.sign(currentSpeed) * (i + 1) * 0.09;
      ghost.position.set(x + game.x + Math.cos(behind) * ringRadius,
        boardY + Math.sin(behind) * ringRadius, z + game.z + 0.16);
    });
    targetMaterial.color.setHex(state === 'playing' ? 0xf5bd68 : 0x8a7648);
  });
  nameplate(game.x, 0.34, game.z + 0.87);
}
