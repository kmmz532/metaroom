// 実績のプラグイン。達成したときに画面の上に通知を出し、達成済みの実績を保存する。
//
//   host.use(achievements({ list: { id: { icon, title, detail } }, onShow(entry) }))
//   const a = host.plugins.get('achievements')
//     a.unlock(id): 初めて達成したときだけ通知して true を返す
//     a.show(icon, title, detail): 保存せずに通知だけ出す
//     a.has(id) / a.unlocked(): 達成済みか / 達成済みの ID の一覧
// icon は Font Awesome の名前（fa- を除いた部分）
import { loadPref, savePref } from '../../prefs.js';

const STORAGE_KEY = 'achievements';
const SHOW_MS = 5000;

export function createAchievements({ list = {}, onShow = () => {}, storageKey = STORAGE_KEY } = {}) {
  const done = new Set(loadPref(storageKey, [], Array.isArray));
  let timer = null;
  function show(icon, title, detail = '') {
    document.querySelector('.achievement')?.remove();
    const box = document.createElement('div');
    box.className = 'achievement';
    box.setAttribute('role', 'status');
    const symbol = document.createElement('i');
    symbol.className = `achievement-icon fa-solid fa-${icon}`;
    symbol.setAttribute('aria-hidden', 'true');
    const text = document.createElement('div');
    const titleLine = document.createElement('div');
    titleLine.className = 'achievement-title';
    titleLine.textContent = title;
    const detailLine = document.createElement('div');
    detailLine.className = 'achievement-detail';
    detailLine.textContent = detail;
    text.append(titleLine, detailLine);
    box.append(symbol, text);
    document.body.append(box);
    clearTimeout(timer);
    timer = setTimeout(() => {
      box.classList.add('is-leaving');
      setTimeout(() => box.remove(), 400);
    }, SHOW_MS);
    onShow({ icon, title, detail });
  }
  function unlock(id) {
    const entry = list[id];
    if (!entry || done.has(id)) return false;
    done.add(id);
    savePref(storageKey, [...done]);
    show(entry.icon, entry.title, entry.detail);
    return true;
  }
  return { show, unlock, has: (id) => done.has(id), unlocked: () => [...done] };
}

export default function achievements(options = {}) {
  return {
    id: 'achievements',
    setup: () => createAchievements(options)
  };
}
