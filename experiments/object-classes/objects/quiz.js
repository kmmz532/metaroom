import { EntityObject } from '../core/entity.js';

const SECONDS = 10;
export const QUESTIONS = [
  { text: '3 × 4 は？', choices: ['7', '12', '34'], answer: 1 },
  { text: '1時間は何分？', choices: ['60', '90', '100'], answer: 0 },
  { text: '三角形の角の数は？', choices: ['2', '4', '3'], answer: 2 }
];

export class Quiz extends EntityObject {
  static state = { phase: 'waiting', question: 0, answers: {}, scores: {}, endsAt: 0 };
  static actions = {
    start: { label: '出題する', when: (quiz) => quiz.state.phase !== 'question' },
    answer: { label: '回答する', reach: 6, accepts: (v) => Number.isInteger(v) && v >= 0 && v < 3 }
  };

  start() {
    if (this.state.phase === 'question') return this.refuse('in-progress');
    this.state.phase = 'question';
    this.state.question = Math.floor(this.world.random() * QUESTIONS.length);
    this.state.answers = {};
    this.state.endsAt = this.world.time + SECONDS;
  }

  answer(player, choice) {
    if (this.state.phase !== 'question') return this.refuse('not-accepting');
    if (player.id in this.state.answers) return this.refuse('already-answered');
    this.state.answers[player.id] = choice;
  }

  tick() {
    const { state, world } = this;
    if (state.phase !== 'question') return;
    const everyone = world.players.every((player) => player.id in state.answers);
    if (!everyone && world.time < state.endsAt) return;
    state.phase = 'result';
    for (const [id, choice] of Object.entries(state.answers))
      if (choice === QUESTIONS[state.question].answer) state.scores[id] = (state.scores[id] ?? 0) + 1;
  }

  playerLeft(player) {
    delete this.state.answers[player.id];
    delete this.state.scores[player.id];
  }
}
