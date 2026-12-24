// 描いた操作の並びを canvas へ描き、描画用のダイアログを出す。
import { createElement } from '../../util.js';
import { decodePoints, encodePoints, MAX_POINTS } from './board.js';

export function drawStroke(ctx, { color, width }, points, { width: w, height: h }) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(points[0][0] * w, points[0][1] * h);
  // 1点だけの線も、丸い点として残す
  if (points.length === 1) ctx.lineTo(points[0][0] * w + 0.01, points[0][1] * h);
  for (const [x, y] of points.slice(1)) ctx.lineTo(x * w, y * h);
  ctx.stroke();
}

export function createPainter({
  texture, title, dialogId = 'paint', background = '#f8fafc', openDialog, onDialogClose, t, operations, perform
}) {
  const board = texture.image;
  const boardCtx = board.getContext('2d');
  const initial = boardCtx.getImageData(0, 0, board.width, board.height);
  const listeners = new Set();
  const pending = new Set(); // 送ったが、まだ板に入っていない操作
  let live = null; // 描いている途中の線 { color, width, points, continued }

  function draw(op) {
    if (op.kind === 'reset') boardCtx.putImageData(initial, 0, 0);
    else if (op.kind === 'clear') {
      boardCtx.fillStyle = background;
      boardCtx.fillRect(0, 0, board.width, board.height);
    } else drawStroke(boardCtx, op, decodePoints(op.points), board);
  }
  function redraw() {
    const list = operations();
    // 最後の全消去より前は見えない
    const start = Math.max(0, list.findLastIndex(({ kind }) => kind !== 'stroke'));
    draw({ kind: 'reset' });
    for (const op of [...list.slice(start), ...pending]) draw(op);
    if (live) drawStroke(boardCtx, live, live.points, board);
    texture.needsUpdate = true;
    for (const listener of listeners) listener();
  }
  async function add(op) {
    pending.add(op);
    await perform('add', op);
    pending.delete(op);
    redraw();
  }

  function open() {
    const panel = createElement('div', 'paint-panel');
    const toolbar = createElement('div', 'paint-toolbar');
    const canvas = document.createElement('canvas');
    canvas.width = board.width;
    canvas.height = board.height;
    canvas.className = 'paint-canvas';
    canvas.style.background = background;
    panel.style.setProperty('--paint-ratio', String(board.width / board.height));
    canvas.setAttribute('aria-label', t('paint.canvas'));
    const ctx = canvas.getContext('2d');
    const refresh = () => ctx.drawImage(board, 0, 0);
    refresh();
    const color = document.createElement('input');
    color.type = 'color';
    color.value = '#1e293b';
    color.setAttribute('aria-label', t('paint.color'));
    const size = document.createElement('select');
    size.setAttribute('aria-label', t('paint.size'));
    for (const [value, label] of [[2, 'paint.thin'], [4, 'paint.medium'], [8, 'paint.thick'], [16, 'paint.extraThick']])
      size.add(new Option(t(label), value));
    size.value = '4';
    let erasing = false;
    const button = (label, fn) => {
      const b = createElement('button', 'btn', { type: 'button', textContent: label });
      b.addEventListener('click', fn);
      return b;
    };
    const setErasing = (on) => {
      erasing = on;
      eraser.textContent = t(on ? 'paint.pen' : 'paint.eraser');
      eraser.setAttribute('aria-pressed', String(on));
    };
    const eraser = button(t('paint.eraser'), () => setErasing(!erasing));
    color.addEventListener('input', () => setErasing(false));
    toolbar.append(
      color, size, eraser,
      button(t('paint.undo'), () => perform('undo')),
      button(t('paint.clear'), () => add({ kind: 'clear' })),
      button(t('paint.reset'), () => add({ kind: 'reset' }))
    );
    let pointer = null;
    const point = (e) => {
      const rect = canvas.getBoundingClientRect();
      return [(e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height];
    };
    const segment = (points) => {
      for (const target of [ctx, boardCtx]) drawStroke(target, live, points, board);
      texture.needsUpdate = true;
    };
    const send = () => add({ kind: 'stroke', color: live.color, width: live.width, continued: live.continued, points: encodePoints(live.points) });
    canvas.addEventListener('pointerdown', (e) => {
      if (pointer !== null || e.button !== 0) return;
      e.preventDefault();
      pointer = e.pointerId;
      canvas.setPointerCapture(pointer);
      live = {
        color: erasing ? background : color.value, width: erasing ? Math.max(12, Number(size.value)) : Number(size.value),
        points: [point(e)], continued: false
      };
      segment(live.points);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pointer) return;
      const last = live.points.at(-1);
      const next = point(e);
      live.points.push(next);
      segment([last, next]);
      if (live.points.length < MAX_POINTS) return;
      void send();
      live = { ...live, points: [next], continued: true };
    });
    const finish = () => {
      if (pointer === null) return;
      pointer = null;
      void send();
      live = null;
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      canvas.addEventListener(type, (e) => { if (e.pointerId === pointer) finish(); });
    panel.append(toolbar, canvas);
    if (!openDialog(dialogId, (typeof title === 'function' ? title() : title) ?? t('paint.title'), panel)) return;
    listeners.add(refresh);
    onDialogClose(() => { finish(); listeners.delete(refresh); });
  }
  return { open, redraw };
}
