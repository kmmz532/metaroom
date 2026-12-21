// 画面の準備を待っている間の「読み込み中」の表示。前の画面のまま止まって見えるため、待っていることを知らせる。
// すぐ終わる待ちではちらつかせない。帯の動きは transform のアニメーションのため、処理が止まっている間も続く
import { createBusyTrack } from './loading-panel.js';

const DELAY_MS = 250; // これより長く待つときだけ出す
const MIN_MS = 400; // 出したら、短くてもこの間は出しておく

export function createWaitingNotice({ label, parent = document.body, now = () => performance.now() }) {
  let el = null;
  let since = null;
  let shownAt = null;
  let disposed = false;

  function create() {
    const node = document.createElement('div');
    node.className = 'loading-panel waiting-notice center-x';
    node.setAttribute('role', 'status');
    const text = document.createElement('div');
    node.append(text, createBusyTrack());
    parent.append(node);
    // role="status" は、文字が後から入ったときに読み上げられる
    text.textContent = label;
    return node;
  }
  return {
    visible: () => !disposed && shownAt !== null,
    // 毎フレーム呼ぶ。waiting: 待っているか
    update(waiting) {
      if (disposed) return;
      const time = now();
      if (waiting) since ??= time;
      else since = null;
      if (shownAt === null && waiting && time - since >= DELAY_MS) {
        el ??= create();
        el.style.display = 'block';
        shownAt = time;
      } else if (shownAt !== null && !waiting && time - shownAt >= MIN_MS) {
        el.style.display = 'none';
        shownAt = null;
      }
    },
    dispose() {
      if (disposed) return false;
      disposed = true;
      el?.remove();
      el = null;
      since = null;
      shownAt = null;
      return true;
    }
  };
}
