// 絵を描くプラグイン。物に貼った canvas のテクスチャを、参加者全員で描く。
// 複数の物に使う場合は、options.id でプラグインの id を変える。id は全員で同じ値にする。
//   texture: 物に貼る CanvasTexture / storageKey: localStorage のキー（省略すると保存しない）
//   title: ダイアログの見出し。文字列か、文字列を返す関数（省略すると paint.title）/ dialogId: ダイアログの種類（既定は paint）
//   background: 消しゴムと全消去の色
//   openDialog(id, title, body) / onDialogClose(fn) / showToast(text)
import { PaintBoard, validOperations } from './board.js';
import { createPainter } from './painter.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

export const lang = { ja_jp, en_us };
export { PaintBoard };

function restore(storageKey) {
  try {
    const operations = JSON.parse(localStorage.getItem(storageKey));
    return validOperations(operations) ? { operations } : undefined;
  } catch { return undefined; }
}

export default function paint({ id = 'paint', storageKey, showToast, ...options }) {
  return {
    id,
    lang,
    setup(context) {
      const { t, entities } = context;
      const board = new PaintBoard();
      const operations = () => board.state.operations;
      async function perform(name, value) {
        const { ok } = await entities.perform(board, name, value);
        if (!ok || !storageKey) return;
        try { localStorage.setItem(storageKey, JSON.stringify(operations())); }
        catch { showToast?.(t('paint.saveFailed')); }
      }
      const painter = createPainter({ t, operations, perform, ...options });
      // PaintBoard は内部状態だけを持つため、E キーのワールド操作として公開しない。
      entities.place(id, board, { state: storageKey && restore(storageKey), onChange: painter.redraw, prompts: false });
      painter.redraw();
      return { open: painter.open };
    }
  };
}
