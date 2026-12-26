import * as THREE from 'three';
import { createHologram } from 'metaroom/plugins/hologram';
import { EntityObject } from 'metaroom/world/entity/entity-object.js';
import { roomPoint } from './layout.js';

// Shared base of the hologram quizzes. Everyone answers each question once.
// The Quiz class holds the rules and context.entities shares its state;
// installQuiz draws that state on a hologram board and passes clicks back.
const TIME_LIMIT = 30;
const LETTERS = ['A', 'B', 'C', 'D'];
const COLORS = ['#e85d75', '#4da3ff', '#53c98b', '#f4bd68'];
const REACH = 4.5;

// draw(level, random): question ids of one round. answerOf(id): index of the right choice.
export class Quiz extends EntityObject {
  static state = { phase: 'idle', level: 1, order: [], index: 0, scores: {}, streaks: {}, answers: {}, waiting: [], endsAt: 0 };
  static actions = {
    advance: { reach: REACH + 1 },
    answer: { accepts: choice => Number.isInteger(choice) && choice >= 0 && choice < 4, reach: REACH + 1 }
  };
  constructor({ draw, answerOf }) {
    super();
    this.draw = draw;
    this.answerOf = answerOf;
  }
  get question() { return this.state.order[this.state.index]; }
  get secondsLeft() { return Math.min(TIME_LIMIT, Math.max(0, Math.ceil(this.state.endsAt - this.world.time))); }

  // Starts a round, or moves on to the next question or the results.
  advance() {
    const { state } = this;
    if (state.phase === 'question') return;
    if (state.phase === 'reveal') {
      if (state.index + 1 >= state.order.length) { state.phase = 'finished'; return; }
      state.index++;
      // Do not wait again for members who left the last question unanswered.
      const answered = Object.keys(state.answers);
      this.ask(answered.length ? answered : Object.keys(state.scores));
      return;
    }
    const again = state.phase === 'finished';
    const players = this.world.players.map(({ id }) => id);
    if (again) state.level++;
    state.order = this.draw(state.level, () => this.world.random());
    state.index = 0;
    state.scores = Object.fromEntries(players.map(id => [id, again ? state.scores[id] ?? 0 : 0]));
    state.streaks = Object.fromEntries(players.map(id => [id, 0]));
    this.ask(players);
  }
  ask(waiting) {
    Object.assign(this.state, { phase: 'question', answers: {}, waiting, endsAt: this.world.time + TIME_LIMIT });
  }
  answer({ id }, choice) {
    const { state } = this;
    if (state.phase !== 'question' || state.answers[id] !== undefined) return;
    state.scores[id] ??= 0; // joined during the round
    state.streaks[id] ??= 0;
    state.answers[id] = choice;
    this.closeWhenReady();
  }
  closeWhenReady() {
    if (this.state.waiting.every(id => this.state.answers[id] !== undefined)) this.close();
  }
  close() {
    const { state } = this;
    const right = this.answerOf(this.question);
    for (const id of Object.keys(state.scores)) {
      if (state.answers[id] === right) state.scores[id] += 100 + state.streaks[id]++ * 20;
      else state.streaks[id] = 0;
    }
    state.phase = 'reveal';
  }
  // Only the deadline is shared, so nothing is sent while the clock runs.
  awake() { return this.state.phase === 'question' && this.world.time >= this.state.endsAt; }
  tick() { this.close(); }
  playerLeft({ id }) {
    const { state } = this;
    if (state.scores[id] === undefined) return;
    for (const table of [state.scores, state.streaks, state.answers]) delete table[id];
    state.waiting = state.waiting.filter(other => other !== id);
    if (!Object.keys(state.scores).length) state.phase = 'idle';
    else if (state.phase === 'question') this.closeWhenReady();
  }
}

// id: entity and exhibit id / spot: [room, dx, dz] / textKey: prefix of the texts / againKey: verb after a round
// describe(question): { text, choices, answer, category?, explanation? }
// choiceLook({ selected, answered, right }): look of a choice button; right is null until the reveal
// onChoose(correct): called on the answering screen only
export function installQuiz(
  { host, x, z, group, box, material, exhibit, hooks, text, colliders, nameplate, localPlayer, entities },
  { id, spot: [room, dx, dz], accent, rug, textKey, againKey, draw, describe, choiceLook, onChoose = () => {} }
) {
  const spot = roomPoint(room, dx, dz);
  const bx = x + spot.x, bz = z + spot.z;
  const say = (key, values) => text(`${textKey}.${key}`, values);
  const label = player => player === entities.selfId ? say('you')
    : host.plugins.get('multiplayer')?.memberLabel?.(player) ?? player;

  // Rug marks the answering spot in front of the hologram.
  box(spot.x, 0.015, spot.z + 1.5, 3.8, 0.03, 1.8, material(rug));
  colliders.push({ minX: bx - 0.5, maxX: bx + 0.5, minZ: bz - 0.5, maxZ: bz + 0.5, topY: 0.35 });
  nameplate?.(spot.x + 2.15, 0.62, spot.z + 0.35, 0);

  const quiz = new Quiz({ draw, answerOf: question => describe(question).answer });
  const hologram = createHologram({
    group, hooks, width: 3.4, height: 2.4, reach: REACH, accent,
    position: new THREE.Vector3(bx, 1.78, bz),
    canClick: () => {
      const p = localPlayer?.group?.position;
      return !p || (p.x - bx) ** 2 + (p.z - bz) ** 2 < REACH ** 2;
    }
  });
  const advance = () => { entities.perform(quiz, 'advance'); };
  const choose = i => {
    onChoose(describe(quiz.question).answer === i);
    entities.perform(quiz, 'answer', i);
  };
  const advanceLabel = () => say(quiz.state.phase === 'reveal' ? 'next' : quiz.state.phase === 'finished' ? againKey : 'start');

  let shownSeconds = null;
  const redraw = () => {
    const { phase, level, order, index, scores, answers } = quiz.state;
    const asking = phase === 'question', revealed = phase === 'reveal';
    const q = asking || revealed ? describe(quiz.question) : null;
    const own = answers[entities.selfId];
    shownSeconds = asking ? quiz.secondsLeft : null;
    const choiceButton = i => ({
      type: 'button', onClick: () => choose(i), label: `${LETTERS[i]}. ${q.choices[i]}`,
      accent: COLORS[i], height: 0.13, disabled: revealed || own !== undefined,
      ...choiceLook({ selected: own === i, answered: own !== undefined, right: revealed ? q.answer === i : null })
    });
    const total = order.length || draw(level, () => 0).length;
    hologram.setContent({ elements: [
      { type: 'text', text: say('title'), size: 'title', align: 'center' },
      { type: 'text', size: 'small', align: 'center', color: '#38e0d0',
        text: say('status', { level, index: Math.min(index + 1, total), total }) + (q?.category ? ' ・' + q.category : '') },
      { type: 'text', align: 'center', height: phase === 'finished' ? 0.34 : 0.15,
        text: q ? q.text : phase === 'idle' ? say('howto')
          : say('finished') + '\n' + Object.entries(scores).sort(([, a], [, b]) => b - a)
            .map(([player, score], i) => `${i + 1}. ${label(player)}  ${score}`).join('\n') },
      ...(q ? [
        { type: 'text', size: 'small', align: 'center',
          text: (revealed ? say('reveal') : say('answered', { answered: Object.keys(answers).length,
            players: Object.keys(scores).length, seconds: shownSeconds })) +
            '   ' + Object.entries(scores).map(([player, score]) => `${label(player)} ${score}`).join('   ') },
        ...(revealed && q.explanation ? [{
          type: 'text', size: 'title', align: 'center', height: 0.16,
          color: own === q.answer ? '#ff4d5a' : '#4da3ff',
          text: (own === q.answer ? '○ ' : '× ') + q.explanation
        }] : []),
        { type: 'row', children: [choiceButton(0), choiceButton(1)] },
        { type: 'row', children: [choiceButton(2), choiceButton(3)] }
      ] : []),
      ...(asking ? [] : [{ type: 'row', children: [
        { type: 'spacer' },
        { type: 'button', flex: 2, height: 0.08, onClick: advance, label: advanceLabel() },
        { type: 'spacer' }
      ] }])
    ] });
  };
  entities.place(`ai-test-room.${id}`, quiz, { position: { x: bx, y: 0, z: bz }, prompts: false, onChange: redraw });
  hooks.on('frame', () => {
    if (quiz.state.phase === 'question' && quiz.secondsLeft !== shownSeconds) redraw();
  }, { active: () => group.visible });

  // One exhibit entry so the hologram is discoverable without clicking;
  // answering itself is by clicking the choices on the panel.
  exhibit(`ai-test-${id}`, () => ({
    target: { x: bx, z: bz + 1.5 }, reach: 1.6, name: say('title'), verb: advanceLabel(), run: advance
  }));
  redraw();
  return { x: bx, z: bz };
}
