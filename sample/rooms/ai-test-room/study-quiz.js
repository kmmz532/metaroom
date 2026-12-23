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

  const hologram = createHologram({
    group, hooks, width: 3.4, height: 2.4, reach: 4.5, accent: '#38e0d0',
    position: new THREE.Vector3(bx, 1.78, bz),
    canClick: () => {
      const p = localPlayer?.group?.position;
      return !p || (p.x - bx) ** 2 + (p.z - bz) ** 2 < 4.5 ** 2;
    },
    onElement: id => (id.startsWith('choice-') ? choose(Number(id.slice(7))) : next())
  });

  const draw = () => {
    const q = questionId();
    const inQuestion = state.phase === 'question' || state.phase === 'reveal';
    const answered = state.answers[selfId()] !== undefined;
    const choiceButton = i => ({
      type: 'button', id: 'choice-' + i,
      label: `${LETTERS[i]}. ${text('quiz.q' + q + '.' + i)}`,
      accent: COLORS[i], height: 0.13,
      tone: state.phase === 'reveal' && ANSWERS[q] === i ? 'success'
        : state.answers[selfId()] === i ? 'warning' : 'normal',
      disabled: state.phase === 'reveal' || answered
    });
    hologram.setContent({ elements: [
      { type: 'text', text: text('quiz.title'), size: 'title', align: 'center' },
      { type: 'text', size: 'small', align: 'center', color: '#38e0d0',
        text: text('quiz.status', { level: state.level,
          index: Math.min(state.index + 1, ROUND), total: ROUND }) },
      { type: 'text', align: 'center', height: state.phase === 'finished' ? 0.34 : 0.15,
        text: state.phase === 'idle' ? text('quiz.howto')
          : state.phase === 'finished' ? text('quiz.finished') + '\n' +
              state.players.slice().sort((a, b) => state.scores[b] - state.scores[a])
                .map((id, i) => `${i + 1}. ${label(id)}  ${state.scores[id]}`).join('\n')
          : text('quiz.q' + q) },
      ...(inQuestion ? [
        { type: 'text', size: 'small', align: 'center',
          text: (state.phase === 'reveal' ? text('quiz.reveal')
            : text('quiz.answered', { answered: Object.keys(state.answers).length,
              players: state.players.length, seconds: Math.ceil(state.timeLeft) })) +
            '   ' + state.players.map(id => `${label(id)} ${state.scores[id]}`).join('   ') },
        { type: 'row', children: [choiceButton(0), choiceButton(1)] },
        { type: 'row', children: [choiceButton(2), choiceButton(3)] }
      ] : []),
      ...(state.phase === 'question' ? [] : [
        { type: 'row', children: [
          { type: 'spacer' },
          { type: 'button', flex: 2, height: 0.08,
            id: state.phase === 'reveal' ? 'next' : state.phase === 'finished' ? 'level-up' : 'start',
            label: state.phase === 'reveal' ? text('quiz.next')
              : state.phase === 'finished' ? text('quiz.levelUp') : text('quiz.start') },
          { type: 'spacer' }
        ]}
      ])
    ]});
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
