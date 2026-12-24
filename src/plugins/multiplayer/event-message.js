// 出来事（multiplayer:send）の検査。1件の長さは JSON の文字数で数える。
// Host は全員の状態をまとめて送るため、参加者より長い内容を送れる。
export const GUEST_EVENT_LENGTH = 512;
export const HOST_EVENT_LENGTH = 16384;

// 送れない理由を返す。送れるなら null
export function eventProblem({ name, data = null }, fromHost) {
  if (typeof name !== 'string' || !/^[\w.:-]{1,64}$/.test(name)) return '名前が不正です';
  let length;
  try {
    length = JSON.stringify(data ?? null).length;
  } catch {
    return '内容を JSON にできません';
  }
  const limit = fromHost ? HOST_EVENT_LENGTH : GUEST_EVENT_LENGTH;
  return length > limit ? `内容が長すぎます（${length}字、上限${limit}字）` : null;
}
