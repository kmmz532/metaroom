import * as THREE from 'three';
import { installQuiz } from './quiz.js';
import { SPI_QUESTIONS, createSpiQuestionOrder } from './spi-questions.js';

// SPI Quiz in room I: ten random questions (language and non-language). Reveal shows a large ○ or ×
// for your own answer with an explanation.
export function installSpiQuiz(context) {
  const { group, hooks } = context;
  // 回答直後に、本人の視界へ○／×をポップ表示して縮小・フェードさせる。
  let feedbackSprite = null;
  let feedbackElapsed = 0;
  const showFeedback = correct => {
    if (feedbackSprite) {
      group.remove(feedbackSprite);
      feedbackSprite.material.map?.dispose();
      feedbackSprite.material.dispose();
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const color = correct ? '#ff4d5a' : '#4da3ff';
    ctx.fillStyle = correct ? 'rgba(125, 24, 38, 0.94)' : 'rgba(20, 75, 135, 0.94)';
    ctx.beginPath(); ctx.arc(128, 128, 112, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 20; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (correct) {
      ctx.beginPath(); ctx.arc(128, 128, 72, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.moveTo(78, 78); ctx.lineTo(178, 178);
      ctx.moveTo(178, 78); ctx.lineTo(78, 178); ctx.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false });
    feedbackSprite = new THREE.Sprite(material);
    feedbackSprite.position.set(board.x, 1.82, board.z + 0.12);
    feedbackSprite.scale.set(1.25, 1.25, 1);
    feedbackSprite.renderOrder = 100;
    group.add(feedbackSprite);
    feedbackElapsed = 0;
  };
  hooks.on('frame', dt => {
    if (!feedbackSprite) return;
    feedbackElapsed += dt;
    const progress = Math.min(1, feedbackElapsed / 0.58);
    const eased = 1 - Math.pow(1 - progress, 3);
    const scale = 1.25 - eased * 0.98;
    feedbackSprite.scale.set(scale, scale, 1);
    feedbackSprite.material.opacity = 1 - progress;
    if (progress >= 1) {
      group.remove(feedbackSprite);
      feedbackSprite.material.map?.dispose();
      feedbackSprite.material.dispose();
      feedbackSprite = null;
    }
  }, { active: () => group.visible });

  const board = installQuiz(context, {
    id: 'spi-quiz', spot: ['I', 0, -1.2], accent: '#f4bd68', rug: 0x4a3a5e, textKey: 'spi', againKey: 'retry',
    draw: (_level, random) => createSpiQuestionOrder(random),
    describe: id => ({ ...SPI_QUESTIONS[id], text: SPI_QUESTIONS[id].question }),
    onChoose: showFeedback,
    choiceLook({ selected, answered, right }) {
      const color = right ? '#ff4d5a' : right === false && selected ? '#4da3ff' : null;
      // 選択済みの回答は無効化後も文字を明るく保ち、選択状態を見失わないようにする。
      return { tone: 'normal', style: color
        ? { fill: right ? 'rgba(125, 24, 38, 0.92)' : 'rgba(20, 75, 135, 0.92)', stroke: color, color: '#ffffff' }
        : { color: selected || !answered ? '#ffffff' : '#b8cbd8' } };
    }
  });
}
