// 短いお知らせ（トースト）。element に文字を入れて一定時間だけ表示する。
// 隠すときは element に hidden クラスを付ける（見た目は利用する側の CSS で決める）
export function createToast(element) {
  let timer = null;
  return function showToast(message, duration = 3500) {
    element.textContent = message;
    element.classList.remove('hidden');
    clearTimeout(timer);
    timer = setTimeout(() => element.classList.add('hidden'), duration);
  };
}
