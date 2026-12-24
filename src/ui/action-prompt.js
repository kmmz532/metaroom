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

const span = (className, text) => {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = text;
  return el;
};

export function renderActionPrompt(element, icon, verb, name = '') {
  element.replaceChildren(icon, span('action-verb', verb), ...(name ? [span('action-target', name)] : []));
  // 表示し直すたびに出現のアニメーションをやり直す
  // （隠れているボタンは、表示したときに始まる。起動時に全体のレイアウトを計算させないため、読み出さない）
  if (element.classList.contains('prompt-enter') && !element.classList.contains('hidden')) {
    element.classList.remove('prompt-enter');
    void element.offsetWidth;
  }
  element.classList.add('prompt-enter');
}

// 1つの物の操作を並べて表示する。どれも直接押せる。選んでいるものに、実行するキーを付ける
//   choices: 操作の配列 / selected: 選んでいる操作 / icon(): 実行するキーのアイコン
//   switchKey・switchLabel: 選ぶキーとその説明 / onPick(操作): 押したとき
export function renderActionChoices(element, { choices, selected, icon, switchKey, switchLabel, onPick }) {
  const head = document.createElement('div');
  head.className = 'action-choices-head';
  if (selected.name) head.append(span('action-target', selected.name));
  if (switchKey) {
    const hint = span('action-switch', '');
    hint.append(keyCapIcon(switchKey), span('', switchLabel));
    head.append(hint);
  }
  const rows = choices.map((action) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'action-choice';
    row.append(icon(), span('action-verb', action.verb));
    if (action === selected) row.setAttribute('aria-current', 'true');
    row.addEventListener('click', () => onPick(action));
    return row;
  });
  element.replaceChildren(head, ...rows);
}
