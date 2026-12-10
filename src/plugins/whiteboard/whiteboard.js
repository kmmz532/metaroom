// ホワイトボードのプラグイン。板の絵（canvas のテクスチャ）を描画用のダイアログで編集し、ブラウザーに保存する。
// 描いた内容は readWhiteboard（PNG の data URL）と applyWhiteboard で、マルチプレイの共有状態として読み書きする。
//   texture: 板に貼る CanvasTexture / storageKey: localStorage のキー
//   openDialog(id, title, body) / onDialogClose(fn) / showToast(text) / t(key)
const createElement = (tag, className = '', props = {}) =>
  Object.assign(document.createElement(tag), { className, ...props });

export function createWhiteboard({ texture: whiteboardTex, storageKey, openDialog, onDialogClose, showToast, t: tr }) {
  const remoteListeners = new Set();
  const whiteboardCanvas = whiteboardTex.image;
  const whiteboardCtx = whiteboardCanvas.getContext('2d');
  const whiteboardDefault = whiteboardCtx.getImageData(0, 0, whiteboardCanvas.width, whiteboardCanvas.height);
  let whiteboardRevision = 0;
  let whiteboardSnapshot = whiteboardCanvas.toDataURL('image/png');
  const readWhiteboard = () => whiteboardSnapshot;
  function applyWhiteboard(value) {
    whiteboardSnapshot = value;
    const revision = ++whiteboardRevision;
    const img = new Image();
    img.onload = () => {
      if (revision !== whiteboardRevision) return;
      if (img.width !== whiteboardCanvas.width || img.height !== whiteboardCanvas.height) return;
      whiteboardCtx.drawImage(img, 0, 0);
      whiteboardTex.needsUpdate = true;
      remoteListeners.forEach((fn) => fn());
    };
    img.src = value;
  }
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const img = new Image();
      img.onload = () => {
        if (whiteboardRevision !== 0) return;
        whiteboardCtx.drawImage(img, 0, 0, whiteboardCanvas.width, whiteboardCanvas.height);
        whiteboardTex.needsUpdate = true;
        whiteboardSnapshot = whiteboardCanvas.toDataURL('image/png');
      };
      img.src = saved;
    }
  } catch {}
  function saveWhiteboard() {
    whiteboardTex.needsUpdate = true;
    whiteboardSnapshot = whiteboardCanvas.toDataURL('image/png');
    try {
      localStorage.setItem(storageKey, whiteboardSnapshot);
    } catch {
      showToast(tr('whiteboard.saveFailed'));
    }
  }
  function openWhiteboard() {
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
    canvas.width = whiteboardCanvas.width;
    canvas.height = whiteboardCanvas.height;
    Object.assign(canvas.style, {
      display: 'block',
      width: 'auto',
      height: 'auto',
      maxWidth: '100%',
      maxHeight: '48dvh',
      margin: 'auto',
      background: '#f8fafc',
      touchAction: 'none',
      cursor: 'crosshair',
      border: '1px solid #94a3b8'
    });
    canvas.setAttribute('aria-label', tr('whiteboard.canvas'));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(whiteboardCanvas, 0, 0);
    const sync = () => {
      whiteboardRevision++;
      whiteboardCtx.drawImage(canvas, 0, 0);
      whiteboardTex.needsUpdate = true;
    };
    const color = document.createElement('input');
    color.type = 'color';
    color.value = '#1e293b';
    color.setAttribute('aria-label', tr('whiteboard.color'));
    const size = document.createElement('select');
    size.setAttribute('aria-label', tr('whiteboard.size'));
    for (const [value, label] of [
      [2, tr('whiteboard.thin')],
      [4, tr('whiteboard.medium')],
      [8, tr('whiteboard.thick')],
      [16, tr('whiteboard.extraThick')]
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
    const eraser = button(tr('whiteboard.eraser'), () => {
      erasing = !erasing;
      eraser.textContent = erasing ? tr('whiteboard.pen') : tr('whiteboard.eraser');
      eraser.setAttribute('aria-pressed', String(erasing));
    });
    color.addEventListener('input', () => {
      erasing = false;
      eraser.textContent = tr('whiteboard.eraser');
      eraser.setAttribute('aria-pressed', 'false');
    });
    const undo = [];
    const remember = () => {
      undo.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (undo.length > 20) undo.shift();
    };
    const commit = () => {
      sync();
      saveWhiteboard();
    };
    toolbar.append(
      color,
      size,
      eraser,
      button(tr('whiteboard.undo'), () => {
        if (undo.length) {
          ctx.putImageData(undo.pop(), 0, 0);
          commit();
        }
      }),
      button(tr('whiteboard.clear'), () => {
        remember();
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        commit();
      }),
      button(tr('whiteboard.reset'), () => {
        remember();
        ctx.putImageData(whiteboardDefault, 0, 0);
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
      ctx.strokeStyle = erasing ? '#f8fafc' : color.value;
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
      saveWhiteboard();
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, finish);
    const refresh = () => {
      if (pointer === null) {
        ctx.drawImage(whiteboardCanvas, 0, 0);
        undo.length = 0;
      }
    };
    panel.append(toolbar, canvas);
    if (!openDialog('whiteboard', tr('whiteboard.title'), panel)) return;
    remoteListeners.add(refresh);
    onDialogClose(() => remoteListeners.delete(refresh));
  }
  return { readWhiteboard, applyWhiteboard, openWhiteboard };
}
