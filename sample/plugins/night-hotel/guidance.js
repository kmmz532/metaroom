// ノーマルの案内のうち、状況に合わせて言い換えるもの。DOM と three.js に依存しない
import { FIRST_THREAT_ROOM } from '../../rooms/night-hotel/room-plan.js';

const THREAT = ['presence', 'warning', 'passing', 'rebound'];
// 初めての人が見落とすと困るため、画面の中央下に出す案内
const PROMINENT = new Set(['guide.goal', 'guide.learnHiding', 'guide.firstPresence', 'guide.firstWarning', 'guide.stayHidden', 'guide.leaveHiding']);

// message は通常の案内の種類、number はいる部屋、front は最前の部屋。言い換えないときは null
export function guidanceFor(message, { number, front, hidden = false, keyPlace = null, hasKey = false, hard = false }) {
  if (hard) return null;
  if (hidden && THREAT.includes(message)) return 'guide.stayHidden';
  if (message === 'hidden') return 'guide.leaveHiding';
  if (front === FIRST_THREAT_ROOM && message === 'presence') return 'guide.firstPresence';
  if (front === FIRST_THREAT_ROOM && message === 'warning') return 'guide.firstWarning';
  if (message === 'findKey' && keyPlace === 'side') return 'guide.findKeySide';
  if (message !== 'next' || number !== front) return null;
  if (number === 1) return 'guide.goal';
  if (number === FIRST_THREAT_ROOM - 1) return 'guide.learnHiding';
  return keyPlace && hasKey ? 'guide.useKey' : null;
}
export const isProminent = (key) => PROMINENT.has(key);

export function chaseCrouchHint(t, { touch, key }) {
  return t(touch ? 'hotel.chaseCrouchTouch' : 'hotel.chaseCrouchKey', { key });
}
