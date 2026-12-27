import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCodeLabCompletions,
  getCodeLabSignatureHelp,
  highlightCodeLabSyntax,
  applyCodeLabEditorKey
} from '../plugins/code-lab/editor.js';

function createArea(value, start = value.length, end = start) {
  return {
    value,
    selectionStart: start,
    selectionEnd: end,
    setRangeText(text, from, to) {
      this.value = this.value.slice(0, from) + text + this.value.slice(to);
      this.selectionStart = this.selectionEnd = from + text.length;
    },
    setSelectionRange(from, to) {
      this.selectionStart = from;
      this.selectionEnd = to;
    }
  };
}

test('補完候補はAPIグループと入力中の接頭辞に一致する', () => {
  assert.deepEqual(getCodeLabCompletions('objects.b').map(item => item.label), ['box']);
  assert.deepEqual(getCodeLabCompletions('avatar.t').map(item => item.label), ['turn', 'teleport']);
  assert.deepEqual(getCodeLabCompletions('metaroom.p').map(item => item.label), ['plugins', 'player']);
  assert.ok(getCodeLabCompletions('cont').map(item => item.label).includes('context'));
  assert.deepEqual(getCodeLabCompletions('objects.unknown'), []);
});

test('シグネチャヘルプは入力中のAPI呼び出しを判定する', () => {
  assert.match(getCodeLabSignatureHelp('await avatar.walk('), /avatar\.walk/);
  assert.equal(getCodeLabSignatureHelp('const value = 1'), null);
});

test('構文ハイライトはユーザー入力のHTMLをエスケープする', () => {
  const html = highlightCodeLabSyntax('<img src=x onerror=alert(1)> & "text"');
  assert.match(html, /&lt;img/);
  assert.match(html, /&gt;/);
  assert.match(html, /&amp;/);
  assert.doesNotMatch(html, /<img/);
});

test('括弧入力は閉じ括弧を補完してカーソルを内側に置く', () => {
  const area = createArea('const value = ');
  let prevented = false;
  assert.equal(applyCodeLabEditorKey(area, {
    key: '(', preventDefault() { prevented = true; }
  }), true);
  assert.equal(prevented, true);
  assert.equal(area.value, 'const value = ()');
  assert.equal(area.selectionStart, 'const value = ('.length);
});

test('Enterはブロック内のインデントを継続する', () => {
  const source = 'if (true) {}';
  const area = createArea(source, source.length - 1);
  applyCodeLabEditorKey(area, { key: 'Enter', preventDefault() {} });
  assert.equal(area.value, 'if (true) {\n  \n}');
  assert.equal(area.selectionStart, 'if (true) {\n  '.length);
});
