const CODE_LAB_COMPLETION_GROUPS = {
  'objects.': ['box', 'sphere', 'cylinder', 'cone', 'torus', 'add', 'list', 'clear', 'group'],
  'avatar.': ['walk', 'strafe', 'turn', 'position', 'rotation', 'teleport', 'setRotation', 'player', 'group'],
  'metaroom.': ['plugins', 'call', 'context', 'host', 'app', 'scene', 'camera', 'renderer', 'hooks', 'player', 'THREE'],
  'input.': ['isKeyDown'],
  'ui.': ['panel'],
  'console.': ['log', 'warn', 'error', 'info'],
  'Math.': ['PI', 'sin', 'cos', 'floor', 'ceil', 'round', 'random', 'abs', 'sqrt']
};
const CODE_LAB_COMPLETIONS = ['const', 'let', 'for', 'while', 'if', 'else', 'function', 'async', 'await', 'return', 'console', 'objects', 'avatar', 'input', 'ui', 'metaroom', 'context', 'host', 'app', 'player', 'THREE', 'scene', 'camera', 'group', 'sandbox', 'hooks', 'document', 'window', 'Math', 'true', 'false', 'null'];

export function getCodeLabCompletions(code, caret = String(code).length) {
  const before = String(code).slice(0, caret);
  const match = before.match(/(?:^|[^\w$])((?:objects|avatar|input|ui|console|Math|metaroom)\.)?([A-Za-z_$][\w$]*)?$/);
  if (!match) return [];
  const group = match[1] || '';
  const prefix = match[2] || '';
  const candidates = group ? (CODE_LAB_COMPLETION_GROUPS[group] || []) : CODE_LAB_COMPLETIONS;
  return candidates.filter(item => item.toLowerCase().startsWith(prefix.toLowerCase())).slice(0, 8)
    .map(label => ({ label, insertText: label }));
}

const CODE_LAB_SIGNATURES = {
  'objects.box': 'objects.box(options?) — 箱を作成。options: x, y, z, color',
  'objects.sphere': 'objects.sphere(options?) — 球を作成。options: x, y, z, color',
  'objects.cylinder': 'objects.cylinder(options?) — 円柱を作成。options: x, y, z, color',
  'objects.cone': 'objects.cone(options?) — 円すいを作成。options: x, y, z, color',
  'objects.torus': 'objects.torus(options?) — ドーナツ形を作成。options: x, y, z, color',
  'avatar.walk': 'avatar.walk(seconds = 1) — 前へ歩く時間（秒）',
  'avatar.strafe': "avatar.strafe(seconds = 1, direction = 'right') — 横へ移動",
  'avatar.turn': 'avatar.turn(degrees = 90) — 回転角度（度）',
  'avatar.position': 'avatar.position() — 現在位置 [x, y, z]（await で取得）',
  'avatar.rotation': 'avatar.rotation() — 現在の向き（度、-180〜180、await で取得）',
  'input.isKeyDown': "input.isKeyDown(key) — 'Space' などのキー状態を調べる",
  'ui.panel': 'ui.panel({ title, x, y, z, width, height }) — ワールド内UIを作成',
  'avatar.teleport': 'avatar.teleport(x, y, z) — その場所へ直接移動',
  'metaroom.plugins.get': "metaroom.plugins.get(pluginId) — プラグインAPIそのものを取得",
  'objects.add': 'objects.add(mesh) — 自分で作ったTHREEオブジェクトを置く',
  'console.log': 'console.log(...values) — 実行ログへ表示',
  'wait': 'wait(seconds) — 指定した秒数だけ待つ',
  'Math.sin': 'Math.sin(radians) — サイン（ラジアン）',
  'Math.cos': 'Math.cos(radians) — コサイン（ラジアン）'
};

export function getCodeLabSignatureHelp(code, caret = String(code).length) {
  const before = String(code).slice(0, caret);
  const match = before.match(/([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\([^()]*$/);
  if (!match) return null;
  return CODE_LAB_SIGNATURES[match[1]] || null;
}

export function highlightCodeLabSyntax(code) {
  const source = String(code);
  const tokenPattern = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:const|let|var|function|return|if|else|for|while|do|break|continue|async|await|new|class|extends|try|catch|finally|throw|switch|case|default|typeof|instanceof|in|of|this|true|false|null|undefined)\b|\b(?:objects|avatar|input|ui|console|Math|metaroom|wait|context|host|app|player|THREE|scene|camera|group|sandbox|hooks|document|window)\b|\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b)/g;
  let html = '', last = 0, match;
  const escape = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  while ((match = tokenPattern.exec(source))) {
    html += escape(source.slice(last, match.index));
    const token = match[0];
    const type = token.startsWith('//') || token.startsWith('/*') ? 'comment'
      : /^["'`]/.test(token) ? 'string'
      : /^\d/.test(token) ? 'number'
      : /^(objects|avatar|input|ui|console|Math|metaroom|wait|context|host|app|player|THREE|scene|camera|group|sandbox|hooks|document|window)$/.test(token) ? 'api'
      : /^(const|let|var|function|return|if|else|for|while|do|break|continue|async|await|new|class|extends|try|catch|finally|throw|switch|case|default|typeof|instanceof|in|of|this|true|false|null|undefined)$/.test(token) ? 'keyword' : 'plain';
    html += type === 'plain' ? escape(token) : '<span class="cl-' + type + '">' + escape(token) + '</span>';
    last = tokenPattern.lastIndex;
  }
  return html + escape(source.slice(last));
}

export function applyCodeLabEditorKey(area, event) {
  const value = area.value;
  const start = area.selectionStart ?? value.length;
  const end = area.selectionEnd ?? start;
  const selected = value.slice(start, end);
  const pairs = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
  const insert = (text, cursor = text.length) => {
    area.setRangeText(text, start, end, 'end');
    const position = start + cursor;
    area.setSelectionRange(position, position);
  };
  if (event.key === 'Tab') {
    event.preventDefault();
    if (start !== end || event.shiftKey) {
      const blockStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      const blockEndIndex = value.indexOf('\n', end);
      const blockEnd = blockEndIndex < 0 ? value.length : blockEndIndex;
      const block = value.slice(blockStart, blockEnd);
      const lines = block.split('\n');
      const changed = lines.map(line => event.shiftKey ? line.replace(/^ {1,2}/, '') : '  ' + line).join('\n');
      area.setRangeText(changed, blockStart, blockEnd, 'end');
      area.setSelectionRange(blockStart, blockStart + changed.length);
    } else {
      insert('  ');
    }
    return true;
  }
  if (event.key === 'Backspace' && start === end && start > 0) {
    const previous = value[start - 1], next = value[start];
    if (pairs[previous] === next) {
      event.preventDefault();
      area.setRangeText('', start - 1, start + 1, 'end');
      area.setSelectionRange(start - 1, start - 1);
      return true;
    }
  }
  if (Object.values(pairs).includes(event.key) && start === end && value[start] === event.key) {
    event.preventDefault();
    area.setSelectionRange(start + 1, start + 1);
    return true;
  }
  if (pairs[event.key]) {
    event.preventDefault();
    insert(event.key + (selected || pairs[event.key]), event.key.length + selected.length);
    return true;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const indent = (value.slice(lineStart, start).match(/^\s*/) || [''])[0];
    const before = value[start - 1] || '';
    const after = value[end] || '';
    const inner = indent + (before === '{' ? '  ' : '');
    if (before === '{' && after === '}') {
      const text = '\n' + inner + '\n' + indent;
      area.setRangeText(text, start, end, 'end');
      const cursor = start + 1 + inner.length;
      area.setSelectionRange(cursor, cursor);
    } else {
      const nextIndent = before === '{' ? inner : after === '}' ? indent.slice(0, Math.max(0, indent.length - 2)) : indent;
      const text = '\n' + nextIndent;
      area.setRangeText(text, start, end, 'end');
      const cursor = start + text.length;
      area.setSelectionRange(cursor, cursor);
    }
    return true;
  }
  return false;
}
