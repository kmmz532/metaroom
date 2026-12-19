import chatMarkdown from '../src/plugins/chat-markdown/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendChatMarkdown } from '../src/plugins/chat-markdown/render.js';

function render(text) {
  const doc = {
    createTextNode: (text) => text,
    createElement: (tag) => ({ tag, children: [], append(node) { this.children.push(node); } })
  };
  const root = { ownerDocument: doc, children: [], append(node) { this.children.push(node); } };
  appendChatMarkdown(root, text);
  return root.children;
}
test('inline chat formatting', () => {
  const nodes = render('**bold** *italic* ~~strike~~ `code` ***both***');
  assert.deepEqual(nodes.filter(n => typeof n !== 'string').map(n => n.tag), ['strong', 'em', 's', 'code', 'strong']);
  assert.equal(nodes[8].children[0].tag, 'em');
});
test('HTML stays literal even inside formatting', () => {
  assert.deepEqual(render('<img src=x onerror=alert(1)>'), ['<img src=x onerror=alert(1)>']);
  assert.equal(render('**<script>**')[0].textContent, '<script>');
});
test('unclosed markers and escaped markers stay literal', () => {
  assert.deepEqual(render('**unfinished'), ['**unfinished']);
  assert.equal(render('\\*literal').join(''), '*literal');
});

test('optional plugin registers only the rendering hook', () => {
  let filter;
  chatMarkdown().setup({ hooks: { filter(name, fn) {
    assert.equal(name, 'chat:render');
    filter = fn;
  } } });
  assert.equal(filter(true, null, '**ignored**'), true);
  const children = [];
  const parent = { ownerDocument: { createTextNode: text => text }, append: node => children.push(node) };
  assert.equal(filter(false, parent, 'plain'), true);
  assert.deepEqual(children, ['plain']);
});
test('unsupported Markdown does not create links or images', () => {
  assert.deepEqual(render('[link](https://example.com) ![image](x)'), ['[link](https://example.com) ![image](x)']);
});
