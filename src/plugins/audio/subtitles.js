// 字幕。鳴った音の説明を画面の右下に並べ、音の来る方向（左右）を矢印で示す。
// 説明の文は言語ファイルの subtitle.<音の名前> とし、文のない音は表示しない
const SHOW_MS = 3000;
const MAX_LINES = 5;

export function createSubtitles({ parent = document.body } = {}) {
  const list = Object.assign(document.createElement('ul'), { className: 'subtitles', hidden: true });
  list.setAttribute('aria-live', 'polite');
  parent.append(list);
  const lines = new Map(); // 文 → { el, timer }
  return {
    show(text, pan = 0) {
      let line = lines.get(text);
      if (!line) {
        const el = document.createElement('li');
        line = { el };
        lines.set(text, line);
        list.prepend(el);
        while (lines.size > MAX_LINES) {
          const [oldest, entry] = lines.entries().next().value;
          clearTimeout(entry.timer);
          entry.el.remove();
          lines.delete(oldest);
        }
      }
      line.el.textContent = `${pan < -0.3 ? '‹ ' : ''}${text}${pan > 0.3 ? ' ›' : ''}`;
      clearTimeout(line.timer);
      line.timer = setTimeout(() => {
        line.el.remove();
        lines.delete(text);
        list.hidden = !lines.size;
      }, SHOW_MS);
      list.hidden = false;
    },
    dispose() {
      for (const { timer } of lines.values()) clearTimeout(timer);
      list.remove();
    }
  };
}
