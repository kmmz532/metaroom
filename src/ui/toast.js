// 短いお知らせ（トースト）。element に文字を入れて一定時間だけ表示する。
// 隠すときは element に hidden クラスを付ける（見た目は利用する側の CSS で決める）
export function createToast(element) {
  // トーストは視覚的に表示するだけでなく、スクリーンリーダーにも通知する。
  // 呼び出し側の HTML に依存せず、共通 API を使うすべての画面で有効にする。
  element.setAttribute('role', 'status');
  element.setAttribute('aria-live', 'polite');
  element.setAttribute('aria-atomic', 'true');

  let timer = null;
  let disposed = false;
  function showToast(message, duration = 3500) {
    if (disposed) return;
    element.textContent = message;
    element.classList.remove('hidden');
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (!disposed) element.classList.add('hidden');
    }, duration);
  }
  showToast.dispose = () => {
    if (disposed) return false;
    disposed = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    element.classList.add('hidden');
    return true;
  };
  return showToast;
}
