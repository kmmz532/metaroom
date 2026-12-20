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
      else value.textContent = t(`sample.help.how.${keys}`);
      const li = el('li');
      li.append(el('span', 'help-action', { textContent: t(`sample.help.${name}`) }), value);
      ul.append(li);
    }
    root.append(el('h2', '', { textContent: t(`sample.help.group.${title}`) }), ul);
  }
  return root;
}

export function createHelp(t) {
  const help = document.createDocumentFragment();
  help.append(
    list('help-pc', KEYS, t),
    list('help-touch', TOUCH, t),
    el('p', 'help-quick-note help-pc', { textContent: t('sample.help.note') })
  );
  return help;
}

export default function help({frame}) {
 return {id:'sample-help',setup({t,onDispose}){
  const fragment=createHelp(t),nodes=[...fragment.childNodes];
  frame.helpCard.append(fragment);
  onDispose(()=>nodes.forEach(node=>node.remove()));
 }};
}
