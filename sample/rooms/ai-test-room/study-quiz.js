import * as THREE from 'three';
import { roomPoint } from './layout.js';
import { createHologram } from 'metaroom/plugins/hologram/index.js';

// Study Quiz: a floating hologram board in room F. Choices are clicked
// directly on the hologram. Everyone answers each question once; the host
// owns question order, answers, scores and the timer, and broadcasts the
// whole state, so guests only send requests. Clearing a round of five
// questions raises the level and moves to a harder pool. Complex game
// state, so it keeps its own sync instead of shared-exhibits.
const ANSWERS = [1, 2, 0, 3, 2, 1, 3, 0, 2, 3, 1, 0];
const ROUND = 5;
const TIME_LIMIT = 30;
const LETTERS = ['A', 'B', 'C', 'D'];
const COLORS = ['#e85d75', '#4da3ff', '#53c98b', '#f4bd68'];

export function installStudyQuiz({ host, x, z, group, box, material, exhibit, hooks, text, colliders, nameplate, localPlayer }) {
  const spot = roomPoint('F', -3.4, -3.9);
  const bx = x + spot.x, bz = z + spot.z;
  const mp = () => host.plugins.get('multiplayer');
  const connected = () => mp()?.isConnected?.() === true;
  const isHost = () => !connected() || mp().isHost();
  const selfId = () => (connected() ? (mp()?.selfId?.() ?? 'local') : 'local');
  const label = id => (id === selfId() ? text('quiz.you') : mp()?.memberLabel?.(id) ?? id);

  // Rug marks the answering spot in front of the hologram.
  box(spot.x, 0.015, spot.z + 1.5, 3.8, 0.03, 1.8, material(0x2e4a5e));
  colliders.push({ minX: bx - 0.5, maxX: bx + 0.5, minZ: bz - 0.5, maxZ: bz + 0.5, topY: 0.35 });
  nameplate?.(spot.x + 2.15, 0.62, spot.z + 0.35, 0);

  let state = { phase: 'idle', level: 1, order: [], index: 0, players: [],
    scores: {}, streaks: {}, answers: {}, timeLeft: TIME_LIMIT };
  const questionId = () => state.order[state.index];
  const wrap = (value, perLine) => {
    const lines = [];
    for (let i = 0; i < value.length; i += perLine) lines.push(value.slice(i, i + perLine));
    return lines.slice(0, 3);
  };

  const hologram = createHologram({
    group, hooks, width: 3.4, height: 2.4, reach: 4.5,
    position: new THREE.Vector3(bx, 1.78, bz),
    canClick: () => {
      const p = localPlayer?.group?.position;
      return !p || (p.x - bx) ** 2 + (p.z - bz) ** 2 < 4.5 ** 2;
    }
  });
  const choiceButtons = [0, 1, 2, 3].map(i => hologram.addButton({
    x: (i % 2 ? 0.82 : -0.82), y: i < 2 ? -0.12 : -0.62, w: 1.52, h: 0.42,
    onClick: () => choose(i)
  }));
  const actionButton = hologram.addButton({
    x: 0, y: -1.02, w: 1.7, h: 0.3, onClick: () => next()
  });

  const draw = () => {
    hologram.redraw((ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(10, 34, 48, 0.82)';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#38e0d0'; ctx.lineWidth = 6; ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.textAlign = 'center'; ctx.fillStyle = '#dff8ff';
      ctx.font = 'bold 54px sans-serif';
      ctx.fillText(text('quiz.title'), w / 2, 74);
      ctx.font = '30px sans-serif'; ctx.fillStyle = '#8fe8dc';
      ctx.fillText(text('quiz.status', { level: state.level,
        index: Math.min(state.index + 1, ROUND), total: ROUND }), w / 2, 120);
      ctx.fillStyle = '#ffffff';
      if (state.phase === 'idle') {
        ctx.font = 'bold 42px sans-serif';
        wrap(text('quiz.howto'), 22).forEach((line, i) => ctx.fillText(line, w / 2, 230 + i * 58));
      } else if (state.phase === 'finished') {
        ctx.font = 'bold 46px sans-serif';
        ctx.fillText(text('quiz.finished'), w / 2, 210);
        ctx.font = '36px sans-serif';
        state.players.slice().sort((a, b) => state.scores[b] - state.scores[a])
          .forEach((id, i) => ctx.fillText(`${i + 1}. ${label(id)}  ${state.scores[id]}`, w / 2, 280 + i * 50));
      } else {
        ctx.font = 'bold 46px sans-serif';
        wrap(text('quiz.q' + questionId()), 20)
          .forEach((line, i) => ctx.fillText(line, w / 2, 195 + i * 56));
        ctx.font = '30px sans-serif'; ctx.fillStyle = '#8fe8dc';
        ctx.fillText(state.phase === 'reveal' ? text('quiz.reveal')
          : text('quiz.answered', { answered: Object.keys(state.answers).length,
            players: state.players.length, seconds: Math.ceil(state.timeLeft) }), w / 2, 372);
        ctx.fillStyle = '#f4bd68'; ctx.font = '28px sans-serif';
        ctx.fillText(state.players.map(id => `${label(id)} ${state.scores[id]}`).join('   '), w / 2, 158);
      }
    });
    choiceButtons.forEach((button, i) => button.redraw((ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const q = questionId();
      const correct = state.phase === 'reveal' && ANSWERS[q] === i;
      const mine = state.answers[selfId()] === i;
      ctx.fillStyle = correct ? 'rgba(46, 160, 90, 0.9)'
        : mine ? 'rgba(190, 140, 40, 0.9)' : 'rgba(16, 60, 84, 0.85)';
      ctx.beginPath(); ctx.roundRect?.(4, 4, w - 8, h - 8, 24); ctx.fill();
      ctx.strokeStyle = COLORS[i]; ctx.lineWidth = 6; ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 44px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const choice = state.phase === 'question' || state.phase === 'reveal'
        ? text('quiz.q' + q + '.' + i) : '';
      ctx.fillText(`${LETTERS[i]}. ${choice}`, w / 2, h / 2, w - 32);
    }));
    actionButton.redraw((ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(20, 110, 110, 0.9)';
      ctx.beginPath(); ctx.roundRect?.(4, 4, w - 8, h - 8, 20); ctx.fill();
      ctx.strokeStyle = '#38e0d0'; ctx.lineWidth = 5; ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 40px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(state.phase === 'reveal' ? text('quiz.next')
        : state.phase === 'finished' ? text('quiz.levelUp') : text('quiz.start'), w / 2, h / 2, w - 24);
    });
  };
  const broadcast = () => {
    draw();
    if (connected() && isHost()) hooks.emit?.('multiplayer:send', 'study-quiz:state', state);
  };

  const pool = level => {
    const base = Math.min(level - 1, 2) * 4;
    const ids = [0, 1, 2, 3].map(i => base + i);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    return [...ids, base + Math.floor(Math.random() * 4)];
  };
  const start = level => {
    if (!isHost()) { hooks.emit?.('multiplayer:send', 'study-quiz:request-start', { level }); return; }
    const players = [...new Set([selfId(), ...(connected() ? mp().members() : [])])];
    state = { phase: 'question', level, order: pool(level), index: 0, players,
      scores: Object.fromEntries(players.map(id => [id, level > 1 ? state.scores[id] ?? 0 : 0])),
      streaks: Object.fromEntries(players.map(id => [id, 0])),
      answers: {}, timeLeft: TIME_LIMIT };
    broadcast();
  };
  const reveal = () => {
    const q = questionId();
    for (const id of state.players) {
      if (state.answers[id] === ANSWERS[q]) {
        state.scores[id] += 100 + state.streaks[id] * 20;
        state.streaks[id]++;
      } else state.streaks[id] = 0;
    }
    state.phase = 'reveal';
    broadcast();
  };
  const answer = (id, choice) => {
    if (!isHost() || state.phase !== 'question' || !state.players.includes(id)) return;
    if (state.answers[id] !== undefined) return;
    state.answers[id] = choice;
    if (Object.keys(state.answers).length >= state.players.length) reveal();
    else broadcast();
  };
  function choose(i) {
    if (state.phase !== 'question') { next(); return; }
    if (isHost()) answer(selfId(), i);
    else hooks.emit?.('multiplayer:send', 'study-quiz:request-answer', { choice: i });
  }
  function next() {
    if (!isHost()) { hooks.emit?.('multiplayer:send', 'study-quiz:request-next', {}); return; }
    if (state.phase === 'idle') { start(1); return; }
    if (state.phase === 'finished') { start(state.level + 1); return; }
    if (state.phase !== 'reveal') return;
    if (state.index + 1 >= ROUND) { state.phase = 'finished'; broadcast(); return; }
    state.index++; state.answers = {}; state.timeLeft = TIME_LIMIT; state.phase = 'question';
    broadcast();
  }
  hooks.on('frame', dt => {
    if (!group.visible) return;
    hologram.update(dt);
    if (!isHost() || state.phase !== 'question') return;
    state.timeLeft -= dt;
    if (state.timeLeft <= 0) reveal();
    else if (Math.ceil(state.timeLeft) !== Math.ceil(state.timeLeft + dt)) broadcast();
  }, { active: () => group.visible });

  hooks.on('multiplayer:event', (name, data, { id }) => {
    if (!connected()) return;
    if (isHost()) {
      if (!mp().members().includes(id)) return;
      if (name === 'study-quiz:request-start' && state.phase !== 'question')
        start(Math.max(1, Math.min(9, data?.level | 0 || 1)));
      if (name === 'study-quiz:request-answer' && Number.isInteger(data?.choice)
        && data.choice >= 0 && data.choice < 4) answer(id, data.choice);
      if (name === 'study-quiz:request-next') next();
    } else if (id === mp().hostId() && name === 'study-quiz:state'
      && data && Array.isArray(data.order) && Array.isArray(data.players)) {
      state = data;
      draw();
    }
  });

  // One exhibit entry so the hologram is discoverable without clicking;
  // answering itself is by clicking the choices on the panel.
  exhibit('ai-test-study-quiz', () => ({
    target: { x: bx, z: bz + 1.5 },
    reach: 1.6,
    name: text('quiz.title'),
    verb: state.phase === 'reveal' ? text('quiz.next')
      : state.phase === 'finished' ? text('quiz.levelUp') : text('quiz.start'),
    run: next
  }));
  draw();
}
