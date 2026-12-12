// 絵を描くプラグイン。任意の物に貼った canvas のテクスチャを、描画用のダイアログで編集し、ブラウザーに保存する。
// 描いた内容は read（PNG の data URL）と apply で、マルチプレイの共有状態として読み書きする。
//   texture: 物に貼る CanvasTexture / storageKey: localStorage のキー（省略すると保存しない）
//   title: ダイアログの見出し。文字列か、文字列を返す関数（省略すると paint.title）/ dialogId: ダイアログの種類（既定は paint）
//   background: 消しゴムと全消去の色
//   openDialog(id, title, body) / onDialogClose(fn) / showToast(text) / t(key)
const createElement = (tag, className = '', props = {}) =>
  Object.assign(document.createElement(tag), { className, ...props });

export function createPaint({
  texture,
  storageKey,
  title,
  dialogId = 'paint',
  background = '#f8fafc',
  openDialog,
  onDialogClose,
  showToast,
  t: tr
}) {
  const remoteListeners = new Set();
  const board = texture.image;
  const boardCtx = board.getContext('2d');
  const initial = boardCtx.getImageData(0, 0, board.width, board.height);
  let revision = 0;
  let snapshot = board.toDataURL('image/png');
  const read = () => snapshot;
  function apply(value) {
    snapshot = value;
    const revision = ++revision;
    const img = new Image();
    img.onload = () => {
      if (revision !== revision) return;
      if (img.width !== board.width || img.height !== board.height) return;
      boardCtx.drawImage(img, 0, 0);
      texture.needsUpdate = true;
      remoteListeners.forEach((fn) => fn());
    };
    img.src = value;
  }
  try {
    const saved = storageKey && localStorage.getItem(storageKey);
    if (saved) {
      const img = new Image();
      img.onload = () => {
        if (revision !== 0) return;
        boardCtx.drawImage(img, 0, 0, board.width, board.height);
        texture.needsUpdate = true;
        snapshot = board.toDataURL('image/png');
      };
      img.src = saved;
    }
  } catch {}
  function save() {
    texture.needsUpdate = true;
    snapshot = board.toDataURL('image/png');
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, snapshot);
    } catch {
      showToast(tr('paint.saveFailed'));
    }
  }
  function open() {
    const panel = createElement('div', '');
    const toolbar = createElement('div', '');
    Object.assign(toolbar.style, {
      display: 'flex',
      flexWrap: 'wrap',
      gap: '8px',
      alignItems: 'center',
      marginBottom: '8px'
    });
    const canvas = document.createElement('canvas');
    canvas.width = board.width;
    canvas.height = board.height;
    Object.assign(canvas.style, {
      display: 'block',
      width: 'auto',
      height: 'auto',
      maxWidth: '100%',
      maxHeight: '48dvh',
      margin: 'auto',
      background,
      touchAction: 'none',
      cursor: 'crosshair',
      border: '1px solid #94a3b8'
    });
    canvas.setAttribute('aria-label', tr('paint.canvas'));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(board, 0, 0);
    const sync = () => {
      revision++;
      boardCtx.drawImage(canvas, 0, 0);
      texture.needsUpdate = true;
    };
    const color = document.createElement('input');
    color.type = 'color';
    color.value = '#1e293b';
    color.setAttribute('aria-label', tr('paint.color'));
    const size = document.createElement('select');
    size.setAttribute('aria-label', tr('paint.size'));
    for (const [value, label] of [
      [2, tr('paint.thin')],
      [4, tr('paint.medium')],
      [8, tr('paint.thick')],
      [16, tr('paint.extraThick')]
    ]) {
      size.add(new Option(label, value));
    }
    size.value = '4';
    let erasing = false;
    const button = (label, fn) => {
      const b = createElement('button', 'btn', { type: 'button', textContent: label });
      b.addEventListener('click', fn);
      return b;
    };
    const eraser = button(tr('paint.eraser'), () => {
      erasing = !erasing;
      eraser.textContent = erasing ? tr('paint.pen') : tr('paint.eraser');
      eraser.setAttribute('aria-pressed', String(erasing));
    });
    color.addEventListener('input', () => {
      erasing = false;
      eraser.textContent = tr('paint.eraser');
      eraser.setAttribute('aria-pressed', 'false');
    });
    const undo = [];
    const remember = () => {
      undo.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (undo.length > 20) undo.shift();
    };
    const commit = () => {
      sync();
      save();
    };
    toolbar.append(
      color,
      size,
      eraser,
      button(tr('paint.undo'), () => {
        if (undo.length) {
          ctx.putImageData(undo.pop(), 0, 0);
          commit();
        }
      }),
      button(tr('paint.clear'), () => {
        remember();
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        commit();
      }),
      button(tr('paint.reset'), () => {
        remember();
        ctx.putImageData(initial, 0, 0);
        commit();
      })
    );
    let pointer = null;
    let last = null;
    const point = (e) => {
      const rect = canvas.getBoundingClientRect();
      return [
        ((e.clientX - rect.left) * canvas.width) / rect.width,
        ((e.clientY - rect.top) * canvas.height) / rect.height
      ];
    };
    const draw = (p) => {
      ctx.strokeStyle = erasing ? background : color.value;
      ctx.lineWidth = erasing ? Math.max(12, Number(size.value)) : Number(size.value);
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(last[0], last[1]);
      ctx.lineTo(p[0] + (p[0] === last[0] && p[1] === last[1] ? 0.01 : 0), p[1]);
      ctx.stroke();
      last = p;
      sync();
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (pointer !== null || e.button !== 0) return;
      e.preventDefault();
      remember();
      pointer = e.pointerId;
      canvas.setPointerCapture(pointer);
      last = point(e);
      draw(last);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId === pointer) draw(point(e));
    });
    const finish = (e) => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      last = null;
      save();
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, finish);
    const refresh = () => {
      if (pointer === null) {
        ctx.drawImage(board, 0, 0);
        undo.length = 0;
      }
    };
    panel.append(toolbar, canvas);
    if (!openDialog(dialogId, (typeof title === 'function' ? title() : title) ?? tr('paint.title'), panel)) return;
    remoteListeners.add(refresh);
    onDialogClose(() => remoteListeners.delete(refresh));
  }
  return { read, apply, open };
}
