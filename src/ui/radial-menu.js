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

// 数値を範囲内に収め、step の刻みに揃える。無効な範囲なら null を返す。
export function normalizeRadialRangeValue(value, range = {}) {
  const { min, max } = range;
  const step = range.step ?? (max - min) / 100;
  if (![min, max, step].every(Number.isFinite) || max <= min || step <= 0) return null;
  const bounded = Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
  const snapped = min + Math.round((bounded - min) / step) * step;
  return Math.min(max, Math.max(min, Number(snapped.toPrecision(12))));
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
  const radial = { open: false, relock: false, path: [], items: [], hover: -1, cursor: { x: 0, y: 0 }, rangePointerId: null };
  const menu = el('div', '', { id: 'radial-menu', inert: true });
  let disposed = false;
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
  const isRangeLevel = (level = currentLevel()) => Boolean(level?.radialRange);
  const isRadialRange = (range) =>
    range &&
    Number.isFinite(range.min) &&
    Number.isFinite(range.max) &&
    normalizeRadialRangeValue(range.min, range) !== null &&
    typeof range.value === 'function' &&
    typeof range.onChange === 'function';

  function readRangeValue(range) {
    return normalizeRadialRangeValue(range.value(), range) ?? range.min;
  }

  function updateRangeDisplay(level) {
    const { radialRange: range } = level;
    const value = readRangeValue(range);
    const progress = (value - range.min) / (range.max - range.min);
    const formatted = typeof range.format === 'function' ? range.format(value) : String(value);
    highlight.style.display = 'block';
    highlight.style.setProperty('--range-progress', `${progress * 100}%`);
    center.textContent = `${formatted}\n${level.label}`;
    center.title = t('metaroom.menu.back');
    center.setAttribute('aria-label', `${level.label}: ${formatted}. ${t('metaroom.menu.back')}`);
  }

  function setRangeValue(level, value) {
    const { radialRange: range } = level;
    const next = normalizeRadialRangeValue(value, range);
    if (next === null || Math.abs(next - readRangeValue(range)) < 1e-9) return;
    range.onChange(next);
    updateRangeDisplay(level);
  }

  function rangeValueAtPointer(event, level) {
    const rect = itemsEl.getBoundingClientRect();
    const x = event.clientX - (rect.left + rect.width / 2);
    const y = event.clientY - (rect.top + rect.height / 2);
    const distance = Math.hypot(x, y);
    const centerRect = center.getBoundingClientRect();
    const innerRadius = Math.max(centerRect.width, centerRect.height) / 2 + 8;
    const outerRadius = Math.min(rect.width, rect.height) / 2 + 8;
    if (distance < innerRadius || distance > outerRadius) return null;
    const turn = (Math.atan2(x, -y) / (Math.PI * 2) + 1) % 1;
    const { min, max } = level.radialRange;
    return min + turn * (max - min);
  }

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
    radial.rangePointerId = null;
    cursor.style.transform = 'translate(-50%, -50%)';
    radial.hover = -1;
    if (isRangeLevel(level)) {
      radial.items = [];
      itemsEl.replaceChildren();
      menu.classList.add('is-range-mode');
      updateRangeDisplay(level);
      return;
    }
    menu.classList.remove('is-range-mode');
    highlight.style.removeProperty('--range-progress');
    center.removeAttribute('aria-label');
    const { items, page } = pageItems(level);
    radial.items = items;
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
    radial.rangePointerId = null;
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
    if (item.range) {
      if (!isRadialRange(item.range)) return;
      radial.path.push({ label: item.label, radialRange: item.range });
      render();
      return;
    }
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
    if (isRangeLevel()) {
      if (radial.rangePointerId === e.pointerId) {
        const value = rangeValueAtPointer(e, currentLevel());
        if (value !== null) setRangeValue(currentLevel(), value);
      }
      return;
    }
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

  // スティックを倒した向き（-1〜1、下が正）で選ぶ。数値の項目では、左右で値を1段ずつ変える
  function steer(x, y) {
    const level = currentLevel();
    if (isRangeLevel(level)) {
      const { radialRange: range } = level;
      const step = range.step ?? (range.max - range.min) / 100;
      if (Math.abs(x) > 0.5) setRangeValue(level, readRangeValue(range) + Math.sign(x) * step);
      return;
    }
    const r = itemsEl.getBoundingClientRect();
    const reach = r.width * 0.34;
    moveCursor({ pointerType: 'mouse', clientX: r.left + r.width / 2 + x * reach, clientY: r.top + r.height / 2 + y * reach });
  }
  // 選んでいる項目を決定する。数値の項目では、前の階層へ戻る
  function confirm() {
    if (isRangeLevel()) back();
    else if (radial.hover >= 0) choose(radial.hover);
  }

  // 項目の上でなくても、選んでいる方向の項目をクリックで決定する
  menu.addEventListener('mousedown', (e) => {
    if (isRangeLevel()) {
      if (!e.target.closest('.radial-center')) e.preventDefault();
      return;
    }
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
  menu.addEventListener('pointerdown', (e) => {
    if (!isRangeLevel() || e.button !== 0) return;
    const value = rangeValueAtPointer(e, currentLevel());
    if (value === null) return;
    radial.rangePointerId = e.pointerId;
    try {
      menu.setPointerCapture?.(e.pointerId);
    } catch {
      // Pointer capture is unavailable in some embedded browsers.
    }
    setRangeValue(currentLevel(), value);
    e.preventDefault();
  });
  const finishRangeDrag = (e) => {
    if (radial.rangePointerId !== e.pointerId) return;
    const pointerId = radial.rangePointerId;
    radial.rangePointerId = null;
    try {
      if (menu.hasPointerCapture?.(pointerId)) menu.releasePointerCapture(pointerId);
    } catch {
      // The pointer may already have been released by the browser.
    }
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) menu.addEventListener(type, finishRangeDrag);
  for (const type of ['pointerdown', 'touchstart']) menu.addEventListener(type, (e) => e.stopPropagation());

  // 開いている間は数字キーで項目を選ぶ。数値調整中は矢印キーで値を変えられる。
  const onKeyDown = (e) => {
      if (!radial.open) return;
      if (isRangeLevel()) {
        if (e.code === 'Backspace') {
          e.stopImmediatePropagation();
          back();
          return;
        }
        const range = currentLevel().radialRange;
        const current = readRangeValue(range);
        const step = range.step ?? (range.max - range.min) / 100;
        const amount = step * (e.shiftKey ? 10 : 1);
        const next = {
          ArrowLeft: current - amount,
          ArrowDown: current - amount,
          ArrowRight: current + amount,
          ArrowUp: current + amount,
          Home: range.min,
          End: range.max
        }[e.code];
        if (next !== undefined) {
          e.preventDefault();
          e.stopImmediatePropagation();
          setRangeValue(currentLevel(), next);
        }
        return;
      }
      if (e.repeat || isMovementKey(e.code)) return;
      if (e.code === 'Backspace') {
        e.stopImmediatePropagation();
        back();
        return;
      }
      const match = /^Digit([1-8])$/.exec(e.code);
      if (!match) return;
      e.stopImmediatePropagation();
      choose(Number(match[1]) - 1);
  };
  window.addEventListener('keydown', onKeyDown, true);

  return {
    state: radial,
    element: menu,
    open,
    close,
    toggle,
    back,
    moveCursor,
    steer,
    confirm,
    dispose() {
      if (disposed) return false;
      disposed = true;
      let failure = null;
      try {
        if (radial.open) close(false);
        else {
          cancelHold();
          radial.rangePointerId = null;
          radial.relock = false;
          document.body.classList.remove('radial-open');
        }
      } catch (error) { failure = error; }
      if (radial.rangePointerId !== null) {
        const pointerId = radial.rangePointerId;
        radial.rangePointerId = null;
        try {
          if (menu.hasPointerCapture?.(pointerId)) menu.releasePointerCapture(pointerId);
        } catch { /* The pointer may already have been released. */ }
      }
      window.removeEventListener('keydown', onKeyDown, true);
      menu.remove();
      if (failure) throw failure;
      return true;
    }
  };
}
