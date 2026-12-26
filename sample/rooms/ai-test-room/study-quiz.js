import { installQuiz } from './quiz.js';

// Study Quiz in room F. Clearing a round of five questions raises the level
// and moves to a harder pool of four questions.
const ANSWERS = [1, 2, 0, 3, 2, 1, 3, 0, 2, 3, 1, 0];

export function drawStudyQuestions(level, random) {
  const base = Math.min(level - 1, 2) * 4;
  const ids = [0, 1, 2, 3].map(i => base + i);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return [...ids, base + Math.floor(random() * 4)];
}

export function installStudyQuiz(context) {
  const { text } = context;
  installQuiz(context, {
    id: 'study-quiz', spot: ['F', -3.4, -3.9], accent: '#38e0d0', rug: 0x2e4a5e, textKey: 'quiz', againKey: 'levelUp',
    draw: drawStudyQuestions,
    describe: q => ({ text: text(`quiz.q${q}`), choices: [0, 1, 2, 3].map(i => text(`quiz.q${q}.${i}`)), answer: ANSWERS[q] }),
    choiceLook: ({ selected, right }) => ({ tone: right ? 'success' : selected ? 'warning' : 'normal' })
  });
}
