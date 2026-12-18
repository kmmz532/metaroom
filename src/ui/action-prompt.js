// 操作の案内。「キーのアイコン・動作・対象」の形でボタンに表示する（スタイルは ui/style.css）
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
  // （隠れているボタンは、表示したときに始まる。起動時に全体のレイアウトを計算させないため、読み出さない）
  if (element.classList.contains('prompt-enter') && !element.classList.contains('hidden')) {
    element.classList.remove('prompt-enter');
    void element.offsetWidth;
  }
  element.classList.add('prompt-enter');
}
