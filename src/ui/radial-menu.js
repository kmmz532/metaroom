// 円形のアクションメニュー。マウスを動かした方向の項目が選ばれ、クリックで決定する。数字キーでも選べる。
// 中央（または右クリック・Backspace）で1つ前の階層へ戻り、最上位では閉じる。
//
// 項目は { label, icon?, active?, disabled?, children?() | run(), hold?(), dialog? }。
// children は開くたびに呼ぶ（状態で中身が変わるため）。dialog が真の項目は、閉じた後にポインターロックへ戻さない
//
//   root: 最上位の階層 { label, children() }
//   canOpen(): 開けるか / onOpen(): 開いたとき（ポインターロックを外したか返す） / onClose(relock): 閉じたとき
//   isMovementKey(code): 移動のキーか（数字キーの処理から除く）
//   t(key): 表示する文字列 / parent: メニューを置く要素
const DEG = Math.PI / 180;
const DEADZONE = 40; // 中央からこの距離（px）までは何も選ばない
const RADIUS = 150;
const PAGE_SIZE = 8; // 1ページに置ける項目の数（ページ送りの項目を含む）。数字キー1〜8で選べる

import { createElement as el } from '../util.js';
import { bindRadialHold } from './radial-hold.js';

// 項目が多い階層は、ページ送りの項目を含めて1ページ8個までに分ける。
// 最初のページは「次のページ」、最後のページは「前のページ」、途中のページは両方を置く
export function radialPages(count, size = PAGE_SIZE) {
  const pages = [];
  for (let start = 0; start < count; ) {
    const first = pages.length === 0;
    const rest = count - start;
    const length = rest <= size - (first ? 0 : 1) ? rest : size - (first ? 1 : 2);
    pages.push([start, start + length]);
    start += length;
  }
  return pages;
}

export function createRadialMenu({
  root,
  canOpen = () => true,
  onOpen = () => false,
  onClose = () => {},
  isMovementKey = () => false,
  t = (key) => key,
  parent = document.body
}) {
  const radial = { open: false, relock: false, path: [], items: [], hover: -1, cursor: { x: 0, y: 0 } };
  const menu = el('div', '', { id: 'radial-menu', inert: true });
  const highlight = el('div', 'radial-highlight');
  const itemsEl = el('div', 'radial-items');
  const center = el('button', 'radial-center');
  const cursor = el('div', 'radial-cursor');
  menu.append(highlight, itemsEl, center, cursor);
  parent.appendChild(menu);

  function pageItems(level) {
    const all = level.children();
    const pages = radialPages(all.length);
    if (pages.length <= 1) return { items: all, page: '' };
    const index = level.pageIndex || 0;
    const [start, end] = pages[index];
    const items = all.slice(start, end);
    const pageLevel = (i) => ({ label: level.label, children: level.children, pageIndex: i });
    if (index > 0) items.push({ label: t('metaroom.menu.previous'), icon: 'chevron-left', page: pageLevel(index - 1) });
    if (index + 1 < pages.length) {
      items.push({ label: t('metaroom.menu.next'), icon: 'chevron-right', page: pageLevel(index + 1) });
    }
    return { items, page: `${index + 1} / ${pages.length}` };
  }

  const currentLevel = () => radial.path[radial.path.length - 1];

  function setHover(i) {
    radial.hover = i;
    [...itemsEl.children].forEach((item, j) => item.classList.toggle('is-hover', j === i));
    highlight.style.display = i < 0 ? 'none' : 'block';
    if (i < 0) return;
    const span = 360 / radial.items.length;
    highlight.style.setProperty('--from', `${i * span - span / 2}deg`);
    highlight.style.setProperty('--span', `${span}deg`);
  }

  let cancelHold = () => {};
  function render() {
    cancelHold();
    const level = currentLevel();
    radial.cursor = { x: 0, y: 0 };
    cursor.style.transform = 'translate(-50%, -50%)';
    const { items, page } = pageItems(level);
    radial.items = items;
    radial.hover = -1;
    const span = 360 / items.length;
    itemsEl.replaceChildren(
      ...items.map((item, i) => {
        // 上を0°として時計回りに並べる
        const rad = i * span * DEG;
        const button = el('button', 'radial-item');
        const icon = el('i', `radial-icon fa-solid fa-${item.icon || 'circle'}`);
        icon.setAttribute('aria-hidden', 'true');
        button.append(icon, el('span', '', { textContent: item.label }), el('kbd', 'key-cap', { textContent: i + 1 }));
        button.classList.toggle('is-active', Boolean(item.active));
        button.classList.toggle('is-disabled', Boolean(item.disabled));
        button.style.left = `${50 + 34 * Math.sin(rad)}%`;
        button.style.top = `${50 - 34 * Math.cos(rad)}%`;
        button.addEventListener('pointerenter', () => setHover(i));
        const hold = !item.disabled && typeof item.hold === 'function' ? bindRadialHold(button, {
          onStart(cancel) { cancelHold(); cancelHold = cancel; },
          onComplete() { close(!item.dialog); item.hold(); }
        }) : null;
        button.addEventListener('click', (e) => {
          e.stopPropagation();
          if (!hold?.consumeClick(e)) choose(i);
        });
        return button;
      })
    );
    const backLabel = t(radial.path.length > 1 ? 'metaroom.menu.back' : 'metaroom.menu.close');
    center.textContent = page ? `${backLabel}\n${page}` : backLabel;
    center.title = page ? `${level.label} ${page}` : level.label;
    setHover(-1);
  }

  function open() {
    if (radial.open || !canOpen()) return;
    radial.relock = Boolean(onOpen());
    radial.open = true;
    radial.path = [root];
    render();
    menu.inert = false;
    menu.classList.add('is-open');
    document.body.classList.add('radial-open');
  }
  function close(relock = true) {
    cancelHold();
    radial.open = false;
    menu.inert = true;
    menu.classList.remove('is-open');
    document.body.classList.remove('radial-open');
    onClose(relock && radial.relock);
    radial.relock = false;
  }
  const toggle = () => (radial.open ? close() : open());
  function back() {
    if (radial.path.length <= 1) return close();
    radial.path.pop();
    render();
  }
  function choose(i) {
    const item = radial.items[i];
    if (!item || item.disabled) return;
    if (item.children || item.page) {
      radial.path.push(item.page || item);
      render();
      return;
    }
    close(!item.dialog);
    item.run();
  }

  // メニューの中心からのマウスの方向で、選ぶ項目を決める
  function moveCursor(e) {
    if (e.pointerType !== 'mouse') return;
    const rect = itemsEl.getBoundingClientRect();
    radial.cursor.x = e.clientX - (rect.left + rect.width / 2);
    radial.cursor.y = e.clientY - (rect.top + rect.height / 2);
    const len = Math.hypot(radial.cursor.x, radial.cursor.y);
    if (len > RADIUS) {
      radial.cursor.x *= RADIUS / len;
      radial.cursor.y *= RADIUS / len;
    }
    cursor.style.transform = `translate(calc(-50% + ${radial.cursor.x}px), calc(-50% + ${radial.cursor.y}px))`;
    if (len < DEADZONE) return setHover(-1);
    const angle = (Math.atan2(radial.cursor.x, -radial.cursor.y) / DEG + 360) % 360;
    const span = 360 / radial.items.length;
    setHover(Math.round(angle / span) % radial.items.length);
  }

  // 項目の上でなくても、選んでいる方向の項目をクリックで決定する
  menu.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.target.closest('.radial-item, .radial-center')) return;
    e.preventDefault();
    if (radial.hover >= 0) choose(radial.hover);
    else close();
  });
  menu.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    back();
  });
  center.addEventListener('click', (e) => {
    e.stopPropagation();
    back();
  });
  for (const type of ['pointerdown', 'touchstart']) menu.addEventListener(type, (e) => e.stopPropagation());

  // 開いている間は、数字キーで項目を選び、Backspace で戻る（ほかの数字キーの操作より先に処理する）
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.repeat || !radial.open || isMovementKey(e.code)) return;
      if (e.code === 'Backspace') {
        e.stopImmediatePropagation();
        back();
        return;
      }
      const match = /^Digit([1-8])$/.exec(e.code);
      if (!match) return;
      e.stopImmediatePropagation();
      choose(Number(match[1]) - 1);
    },
    true
  );

  return { state: radial, element: menu, open, close, toggle, back, moveCursor };
}
