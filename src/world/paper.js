// 紙に書かれた文章の絵（addText の paper）。見出しと、幅に合わせて改行した本文を描く。
const MARGIN = 0.09; // 紙の幅に対する余白

// 幅に収まるように改行する。英単語は途中で分けない
export function wrapLines(text, width, measure) {
  const lines = [];
  for (const paragraph of String(text).split('\n')) {
    let line = '';
    for (const part of paragraph.match(/[!-~]+|[^!-~]/g) ?? []) {
      // 紙の幅より長い語は、文字ごとに分ける
      for (const piece of measure(part) > width ? [...part] : [part]) {
        // 行の先頭に置かない文字は、幅を超えても前の行に続ける
        if (line && measure(line + piece) > width && !/^[、。，．」』）】！？ー…]/.test(piece)) {
          lines.push(line);
          line = piece.trimStart();
        } else line += piece;
      }
    }
    lines.push(line);
  }
  return lines;
}

export function drawPaper(canvas, { title, text, paper, ink }) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const margin = width * MARGIN;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, width, height);
  // 紙の色むらと、縁の焼け
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(70,45,15,0.035)';
    const [x, y] = [(i * 7919) % width, (i * 104729) % height];
    ctx.fillRect(x, y, 4 + (i % 23), 1 + (i % 3));
  }
  const edge = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.4, width / 2, height / 2, Math.hypot(width, height) / 2);
  edge.addColorStop(0, 'rgba(90,60,20,0)');
  edge.addColorStop(1, 'rgba(90,60,20,0.2)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = ink;
  ctx.textBaseline = 'top';
  const inner = width - margin * 2;
  let top = margin;
  if (title) {
    let size = width * 0.075;
    ctx.font = `bold ${size}px sans-serif`;
    size *= Math.min(1, inner / ctx.measureText(title).width);
    ctx.font = `bold ${size}px sans-serif`;
    ctx.fillText(title, margin, top);
    top += size * 1.35;
    ctx.fillRect(margin, top, inner, Math.max(2, width * 0.003));
    top += size * 0.6;
  }
  // 長い文章は、紙に収まるまで文字を小さくする
  let size = width * 0.06;
  let lines;
  for (;;) {
    ctx.font = `${size}px sans-serif`;
    lines = wrapLines(text, inner, (part) => ctx.measureText(part).width);
    if (lines.length * size * 1.6 <= height - margin - top || size < 12) break;
    size *= 0.94;
  }
  lines.forEach((line, index) => ctx.fillText(line, margin, top + index * size * 1.6));
}
