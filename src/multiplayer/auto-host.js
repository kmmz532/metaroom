// ページを開いたときにルームを作成するかを決める。
// join の指定がある（招待リンクなど、ほかのホストの部屋に入る前提の）URL では、設定が有効でも作成しない
export function shouldAutoHost(enabled, { search = '', hash = '' } = {}) {
  if (!enabled) return false;
  return ![search, hash].some((part) => new URLSearchParams(part.replace(/^[?#]/, '')).has('join'));
}
