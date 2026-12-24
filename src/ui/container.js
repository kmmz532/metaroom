// 描画先の要素を決める。container は要素の id か、要素そのもの。見た目は id に依存せず、class の metaroom-canvas に付ける
export const DEFAULT_CONTAINER = 'canvas-container';

// 戻り値の dispose() は、作った要素と付けた class を取り除く
// <head> の中の <script> から呼ばれた場合は、まだ body がない。ここで body を始めさせる。
// 要素を作って足すと後から来る <body> と2つになるため、HTML の続きとして書く。後の <body> の属性はこの body に付く
function ensureBody(doc) {
  if (doc.body) return;
  try { doc.write('<body>'); } catch { /* XHTML では使用できない */ }
  if (!doc.body) throw new Error('createMetaroom: body の読み込み前に実行されました。<script> を <body> の中に置いてください');
}

export function resolveContainer(container = DEFAULT_CONTAINER, doc = document) {
  ensureBody(doc);
  let element = typeof container === 'string' ? doc.getElementById(container) : container;
  const created = !element && container === DEFAULT_CONTAINER;
  if (created) {
    element = doc.createElement('div');
    element.id = container;
    doc.body.prepend(element);
  }
  if (typeof element?.append !== 'function')
    throw new Error(`createMetaroom: container には、ページにある要素の id か要素を指定してください: ${container}`
      + (doc.readyState === 'loading' ? '（<script> より後に書いた要素は、まだ参照できません）' : ''));
  const marked = element !== doc.body && !element.classList.contains('metaroom-canvas');
  if (marked) element.classList.add('metaroom-canvas');
  return {
    element,
    dispose() {
      if (created) element.remove();
      else if (marked) element.classList.remove('metaroom-canvas');
    }
  };
}
