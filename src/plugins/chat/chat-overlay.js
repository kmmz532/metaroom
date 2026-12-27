// チャットの画面（画面左下に重ねて表示する）
// - 届いた発言は一定時間表示し、徐々に消す
// - open() で入力欄を開き、Enter で送信、Esc で閉じる。開いている間は過去の発言も表示する
// - 入力欄で上下キーを押すと、送信した発言の履歴を呼び出す（ページを閉じるまで保持する）
// - 入力の候補は上下キーで選び、Tab で補完する（続けて押すと次の候補）
// - 送信した文字列は onSend に渡す。送受信そのものはこの画面の外で行う
import { createElement as el } from '../../util.js';

const HISTORY_LIMIT = 50;

export function createChatOverlay({ config, t, onSend, renderMessage = (parent, text) => parent.append(parent.ownerDocument.createTextNode(text)), suggestions = () => [], parent = document.body, toolbar }) {
  const root = el('div', 'chat-overlay');
  root.setAttribute('aria-label', t('chat.label'));
  const log = el('ol', 'chat-overlay-log');
  log.setAttribute('aria-live', 'polite');
  // 閉じている間は hidden 属性でも隠す。CSS（metaroom.min.css）が
  // 古いキャッシュや未読込でも、素の入力欄が左上に出ないようにする
  const form = el('form', 'chat-overlay-form', { hidden: true });
  const input = el('input', 'chat-overlay-input', {
    type: 'text',
    maxLength: config.maxLength,
    autocomplete: 'off',
    placeholder: t('chat.placeholder')
  });
  input.setAttribute('aria-label', t('chat.input'));
  input.setAttribute('enterkeyhint', 'send');
  const hint = el('div', 'chat-input-suggestions', { hidden: true });
  let matches = [];
  // choices: 選べる候補 / selected: 選んでいる位置 / picked: 上下キーで選んだ / cycling: Tab で順に補完している
  let choices = [];
  let selected = 0;
  let picked = false;
  let cycling = false;
  const select = (index) => {
    selected = (index + choices.length) % choices.length;
    matches.forEach((item, i) => {
      const option = hint.children[i];
      const active = item === choices[selected];
      option.classList[active ? 'add' : 'remove']('is-selected');
      if (active) option.scrollIntoView?.({ block: 'nearest' });
    });
  };
  const updateHint = () => {
    matches = suggestions(input.value);
    choices = matches.filter((item) => !item.hint);
    picked = cycling = false;
    hint.hidden = !matches.length;
    hint.replaceChildren();
    for (const item of matches) {
      const option = el('button', 'chat-input-suggestion', { type: 'button' });
      const label = item.label ?? item.completion;
      option.textContent = label + (item.description ? ' — ' + item.description : '');
      option.addEventListener('pointerdown', (e) => e.preventDefault());
      option.addEventListener('click', () => { if (!item.hint) complete(item); });
      hint.append(option);
    }
    if (choices.length) select(0);
  };
  const complete = (item) => {
    input.value = item.completion;
    input.focus({ preventScroll: true });
    updateHint();
  };
  // 候補が1つなら補完して次の引数へ進み、複数なら Tab を押すたびに切り替える
  const tab = (step) => {
    if (choices.length === 1) return complete(choices[0]);
    if (cycling) select(selected + step);
    cycling = true;
    // 末尾の空白は付けない。空白を入力すると次の引数の候補が出る
    input.value = choices[selected].completion.trimEnd();
  };
  form.append(hint, input);
  // 送信した発言の履歴。cursor が history.length のときは、入力中の下書き
  const history = [];
  let cursor = 0;
  let draft = '';
  const recall = (step) => {
    const next = cursor + step;
    if (next < 0 || next > history.length) return;
    if (cursor === history.length) draft = input.value;
    cursor = next;
    input.value = history[cursor] ?? draft;
    input.setSelectionRange(input.value.length, input.value.length);
    updateHint();
  };
  input.addEventListener('input', () => {
    cursor = history.length;
    updateHint();
  });
  root.append(log, form);
  parent.append(root);

  let isOpen = false;
  const open = ({ immediate = false, text = '' } = {}) => {
    if (isOpen) return;
    isOpen = true;
    document.exitPointerLock?.();
    root.classList.add('is-open');
    form.hidden = false;
    input.value = text;
    cursor = history.length;
    updateHint();
    // 開くキーの文字が入力欄に入らないよう、次のフレームで移る
    if (immediate) input.focus({ preventScroll: true });
    else requestAnimationFrame(() => { if (isOpen) input.focus({ preventScroll: true }); });
    log.scrollTop = log.scrollHeight;
  };
  const close = () => {
    if (!isOpen) return;
    isOpen = false;
    root.classList.remove('is-open');
    form.hidden = true;
    input.blur();
    log.scrollTop = log.scrollHeight;
  };

  // kind: chat（発言）/ self（自分の発言）/ system（参加・退出などのお知らせ）/ error（コマンドの失敗）
  const show = ({ name = '', text, kind = 'chat' }) => {
    const atBottom = !isOpen || log.scrollHeight - log.scrollTop - log.clientHeight <= 24;
    const line = el('li', `chat-overlay-line is-${kind}`);
    if (name) line.append(el('span', 'chat-overlay-name', { textContent: name }));
    if (kind === 'chat' || kind === 'self') renderMessage(line, text);
    else line.append(document.createTextNode(text));
    log.append(line);
    while (log.children.length > config.maxLines) log.firstElementChild.remove();
    if (atBottom) log.scrollTop = log.scrollHeight;
    setTimeout(() => line.classList.add('is-fading'), config.visibleMs);
    setTimeout(() => line.classList.add('is-old'), config.visibleMs + config.fadeMs);
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    close();
    if (!text) return;
    if (history.at(-1) !== text) history.push(text);
    if (history.length > HISTORY_LIMIT) history.shift();
    onSend?.(text);
  });
  input.addEventListener('keydown', (e) => {
    // 部屋の操作キーやメニューの Esc として扱わない
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Tab' && choices.length) {
      e.preventDefault();
      tab(e.shiftKey ? -1 : 1);
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const step = e.key === 'ArrowUp' ? -1 : 1;
      // 履歴をたどっている間は、候補が表示されていても履歴を優先する
      if (choices.length && cursor === history.length) {
        select(selected + step);
        picked = true;
        cycling = false;
      } else recall(step);
      return;
    }
    // 上下キーで選んだ候補は、Enter で入力欄に入れる
    if (e.key === 'Enter' && picked && choices[selected].completion.trim() !== input.value.trim()) {
      e.preventDefault();
      complete(choices[selected]);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  });
  input.addEventListener('keyup', (e) => e.stopPropagation());
  input.addEventListener('blur', () => {
    if (isOpen && !input.value.trim()) close();
  });
  for (const type of ['pointerdown', 'wheel', 'touchstart']) root.addEventListener(type, (e) => e.stopPropagation());

  // キーボードのない環境向けのボタン。toolbar に frame を渡すと
  // addButton 経由になり、フック top-bar:buttons で消す・書き換えられる。
  // 要素を渡した場合は従来どおり直接置く
  let button = null;
  if (toolbar?.addButton) {
    button = toolbar.addButton({
      area: 'toolbar', id: 'btn-chat', icon: 'comment', label: t('chat.button'),
      onClick: () => (isOpen ? close() : open({ immediate: true }))
    });
  } else if (toolbar) {
    button = el('button', 'btn', { type: 'button', title: t('chat.button') });
    button.innerHTML = '<i class="icon fa-solid fa-comment" aria-hidden="true"></i><span></span>';
    button.querySelector('span').textContent = t('chat.button');
    button.addEventListener('click', () => (isOpen ? close() : open({ immediate: true })));
    toolbar.append(button);
  }

  const dispose = () => {
    root.remove();
    button?.remove();
  };

  return { open, close, show, clear: () => log.replaceChildren(), isOpen: () => isOpen, dispose };
}
