import * as THREE from 'three';
import { roomPoint } from './layout.js';
import { createHologram } from 'metaroom/plugins/hologram/index.js';

// SPI Quiz: a floating hologram board in room G southwest. Choices are clicked
// directly on the hologram. Everyone answers each question once; the host
// owns question order, answers, scores and the timer, and broadcasts the
// whole state, so guests only send requests. Clearing a round of five
// questions (language and non-language). Reveal shows a large ○ or ×
// for your own answer with an explanation. Complex game
// state, so it keeps its own sync instead of shared-exhibits.
const ANSWERS = [2, 0, 3, 1, 2, 1, 3, 0, 2, 1];
const ROUND = 10;
const TIME_LIMIT = 30;
const LETTERS = ['A', 'B', 'C', 'D'];
const COLORS = ['#e85d75', '#4da3ff', '#53c98b', '#f4bd68'];

export function installSpiQuiz({ host, x, z, group, box, material, exhibit, hooks, text, colliders, nameplate, localPlayer }) {
  const spot = roomPoint('I', 0, -1.2);
  const bx = x + spot.x, bz = z + spot.z;
  const mp = () => host.plugins.get('multiplayer');
  const connected = () => mp()?.isConnected?.() === true;
  const isHost = () => !connected() || mp().isHost();
  const selfId = () => (connected() ? (mp()?.selfId?.() ?? 'local') : 'local');
  const label = id => (id === selfId() ? text('spi.you') : mp()?.memberLabel?.(id) ?? id);

  // Rug marks the answering spot in front of the hologram.
  box(spot.x, 0.015, spot.z + 1.5, 3.8, 0.03, 1.8, material(0x4a3a5e));
  colliders.push({ minX: bx - 0.5, maxX: bx + 0.5, minZ: bz - 0.5, maxZ: bz + 0.5, topY: 0.35 });
  nameplate?.(spot.x + 2.15, 0.62, spot.z + 0.35, 0);

  let state = { phase: 'idle', level: 1, order: [], index: 0, players: [],
    scores: {}, streaks: {}, answers: {}, timeLeft: TIME_LIMIT };
  const questionId = () => state.order[state.index];

  const hologram = createHologram({
    group, hooks, width: 3.4, height: 2.4, reach: 4.5, accent: '#f4bd68',
    position: new THREE.Vector3(bx, 1.78, bz),
    canClick: () => {
      const p = localPlayer?.group?.position;
      return !p || (p.x - bx) ** 2 + (p.z - bz) ** 2 < 4.5 ** 2;
    }
  });

  const draw = () => {
    const q = questionId();
    const inQuestion = state.phase === 'question' || state.phase === 'reveal';
    const answered = state.answers[selfId()] !== undefined;
    const choiceButton = i => {
      const selected = state.answers[selfId()] === i;
      return {
        type: 'button', onClick: () => choose(i),
        label: `${LETTERS[i]}. ${text('spi.q' + q + '.' + i)}`,
        accent: COLORS[i], height: 0.13,
        tone: state.phase === 'reveal' && ANSWERS[q] === i ? 'success'
          : selected ? 'warning' : 'normal',
        // 選択済みの回答は無効化後も文字を明るく保ち、選択状態を見失わないようにする。
        style: { color: selected ? '#ffffff' : answered ? '#b8cbd8' : '#ffffff' },
        disabled: state.phase === 'reveal' || answered
      };
    };
    hologram.setContent({ elements: [
      { type: 'text', text: text('spi.title'), size: 'title', align: 'center' },
      { type: 'text', size: 'small', align: 'center', color: '#38e0d0',
        text: text('spi.status', { index: Math.min(state.index + 1, ROUND), total: ROUND }) },
      { type: 'text', align: 'center', height: state.phase === 'finished' ? 0.34 : 0.15,
        text: state.phase === 'idle' ? text('spi.howto')
          : state.phase === 'finished' ? text('spi.finished') + '\n' +
              state.players.slice().sort((a, b) => state.scores[b] - state.scores[a])
                .map((id, i) => `${i + 1}. ${label(id)}  ${state.scores[id]}`).join('\n')
          : text('spi.q' + q) },
      ...(inQuestion ? [
        { type: 'text', size: 'small', align: 'center',
          text: (state.phase === 'reveal' ? text('spi.reveal')
            : text('spi.answered', { answered: Object.keys(state.answers).length,
              players: state.players.length, seconds: Math.ceil(state.timeLeft) })) +
            '   ' + state.players.map(id => `${label(id)} ${state.scores[id]}`).join('   ') },
        ...(state.phase === 'reveal' ? [{
          type: 'text', size: 'title', align: 'center', height: 0.16,
          color: state.answers[selfId()] === ANSWERS[q] ? '#53c98b' : '#e85d75',
          text: (state.answers[selfId()] === ANSWERS[q] ? '○ ' : '× ')
            + text('spi.explain' + q)
        }] : []),
        { type: 'row', children: [choiceButton(0), choiceButton(1)] },
        { type: 'row', children: [choiceButton(2), choiceButton(3)] }
      ] : []),
      ...(state.phase === 'question' ? [] : [
        { type: 'row', children: [
          { type: 'spacer' },
          { type: 'button', flex: 2, height: 0.08,
            onClick: () => next(),
            label: state.phase === 'reveal' ? text('spi.next')
              : state.phase === 'finished' ? text('spi.retry') : text('spi.start') },
          { type: 'spacer' }
        ]}
      ])
    ]});
  };
  const broadcast = () => {
    draw();
    if (connected() && isHost()) hooks.emit?.('multiplayer:send', 'spi-quiz:state', state);
  };

  const pool = () => {
    const ids = ANSWERS.map((_, i) => i);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    return ids;
  };
  const start = level => {
    if (!isHost()) { hooks.emit?.('multiplayer:send', 'spi-quiz:request-start', { level }); return; }
    const players = [...new Set([selfId(), ...(connected() ? mp().members() : [])])];
    state = { phase: 'question', level, order: pool(), index: 0, players,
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
    else hooks.emit?.('multiplayer:send', 'spi-quiz:request-answer', { choice: i });
  }
  function next() {
    if (!isHost()) { hooks.emit?.('multiplayer:send', 'spi-quiz:request-next', {}); return; }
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
      if (name === 'spi-quiz:request-start' && state.phase !== 'question')
        start(Math.max(1, Math.min(9, data?.level | 0 || 1)));
      if (name === 'spi-quiz:request-answer' && Number.isInteger(data?.choice)
        && data.choice >= 0 && data.choice < 4) answer(id, data.choice);
      if (name === 'spi-quiz:request-next') next();
    } else if (id === mp().hostId() && name === 'spi-quiz:state'
      && data && Array.isArray(data.order) && Array.isArray(data.players)) {
      state = data;
      draw();
    }
  });

  // One exhibit entry so the hologram is discoverable without clicking;
  // answering itself is by clicking the choices on the panel.
  exhibit('ai-test-spi-quiz', () => ({
    target: { x: bx, z: bz + 1.5 },
    reach: 1.6,
    name: text('spi.title'),
    verb: state.phase === 'reveal' ? text('spi.next')
      : state.phase === 'finished' ? text('spi.retry') : text('spi.start'),
    run: next
  }));
  draw();
}
