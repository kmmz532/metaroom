// 操作の案内。「キーのアイコン・動作・対象」の形でボタンに表示する（スタイルは ui/style.css）
// icon(): 案内の先頭に置く要素を返す。省略すると右クリックのアイコンを置く
export function mouseRightIcon(label = '') {
  const icon = document.createElement('span');
  icon.className = 'mouse-right-icon';
  icon.setAttribute('role', 'img');
  if (label) {
    icon.title = label;
    icon.setAttribute('aria-label', label);
  }
  return icon;
}

export function keyCapIcon(key) {
  const icon = document.createElement('kbd');
  icon.className = 'key-cap';
  icon.textContent = key;
  return icon;
}

export function renderActionPrompt(element, icon, verb, name = '') {
  const span = (className, text) => {
    const el = document.createElement('span');
    el.className = className;
    el.textContent = text;
    return el;
  };
  element.replaceChildren(icon, span('action-verb', verb), ...(name ? [span('action-target', name)] : []));
  // 表示し直すたびに出現のアニメーションをやり直す
  element.classList.remove('prompt-enter');
  void element.offsetWidth;
  element.classList.add('prompt-enter');
}

// 操作（createActions の onChange に渡す値）に合わせて、ボタンの表示と非表示を切り替える関数を返す
export function createActionPrompt(element, { icon = () => mouseRightIcon() } = {}) {
  return (action) => {
    if (action) renderActionPrompt(element, icon(), action.verb, action.name);
    element.classList.toggle('hidden', !action);
  };
}
