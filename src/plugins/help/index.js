// 操作ガイドの中身。キーボードとマウスの一覧と、タッチの一覧を作り、使っている方だけを表示する（metaroom の style.css の help-pc・help-touch）。
// キーの表記（data-binding）は、今の割り当てに合わせて metaroom が書き換える
const el = (tag, className = '', props = {}) => Object.assign(document.createElement(tag), { className }, props);

// [見出し, [[操作の名前, キー割り当ての ID の配列か、説明の文字列]]]
const KEYS = [
  [
    'move',
    [
      ['move', ['forward', 'left', 'backward', 'right']],
      ['run', ['sprint']],
      ['jump', ['jump']],
      ['crouch', ['sneak']],
      ['crouchToggle', ['crouch']],
      ['sit', ['sit']],
      ['prone', ['prone']]
    ]
  ],
  [
    'action',
    [
      ['interact', ['interact']],
      ['interactNext', ['interactNext']],
      ['menu', ['menu']],
      ['chat', ['chat']]
    ]
  ],
  [
    'view',
    [
      ['look', 'drag'],
      ['zoom', 'wheel'],
      ['cycleView', ['cycleView']],
      ['photo', ['photo']]
    ]
  ]
];
const TOUCH = [
  [
    'touch',
    [
      ['move', 'stick'],
      ['look', 'swipe'],
      ['zoom', 'pinch'],
      ['interact', 'prompt'],
      ['menu', 'menuButton'],
      ['bar', 'handle']
    ]
  ]
];

function list(className, groups, t) {
  const root = el('div', className);
  for (const [title, rows] of groups) {
    const ul = el('ul', 'help-shortcuts');
    for (const [name, keys] of rows) {
      const value = el('span', 'help-keys');
      if (Array.isArray(keys))
        for (const id of keys) {
          const key = el('kbd');
          key.dataset.binding = id;
          value.append(key);
        }
      else value.textContent = t(`metaroom.help.how.${keys}`);
      const li = el('li');
      li.append(el('span', 'help-action', { textContent: t(`metaroom.help.${name}`) }), value);
      ul.append(li);
    }
    root.append(el('h2', '', { textContent: t(`metaroom.help.group.${title}`) }), ul);
  }
  return root;
}

export function createHelpContent(t) {
  const help = document.createDocumentFragment();
  help.append(
    list('help-pc', KEYS, t),
    list('help-touch', TOUCH, t),
    el('p', 'help-quick-note help-pc', { textContent: t('metaroom.help.note') })
  );
  return help;
}

// 操作ガイド（中身＋topbarの「操作」ボタン）。カードの土台と開閉キー（KeyH）は
// Core側にあり、このプラグインは中身とボタンを出す。外すと両方消える。
export default function help(options = {}) {
  const { buttonId = 'btn-help', label, ...unknown } = options;
  if (Object.keys(unknown).length)
    throw new Error(`help プラグイン: 不明なオプション ${Object.keys(unknown).join('・')}`);
  return {
    id: 'help',
    setup(context) {
      const frame = context.ui.frame;
      const fragment = createHelpContent(context.t);
      const nodes = [...fragment.childNodes];
      frame.helpCard.append(fragment);
      const toggle = () => frame.toggleHelp();
      let button = buttonId ? document.getElementById(buttonId) : null;
      const created = !button && Boolean(buttonId);
      if (created)
        button = frame.addButton({
          area: 'toolbarEnd', id: buttonId,
          label: label ?? context.t('metaroom.help.button'), onClick: toggle
        });
      else if (button) button.addEventListener('click', toggle);
      context.onDispose?.(() => {
        nodes.forEach((node) => node.remove());
        if (created) button?.remove();
        else button?.removeEventListener('click', toggle);
      });
      return { toggle, button };
    }
  };
}
