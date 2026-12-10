import { cleanText, createRateLimiter, MAX_NAME_LENGTH, MAX_TEXT_LENGTH, validateChat } from './chat-text.js';

// 表示名とチャットのやり取り。参加者はホストへ送り、ホストが送信者の ID を付けて全員へ中継する。
// room: { selfId(), isHost(), isMember(id), broadcast(msg, except), send(conn, msg) }
// events: chat(sender, { name, text })、name(sender, name)
export function createChatRelay({ room, myName, limiter = createRateLimiter(), events = {} }) {
  const names = new Map();
  const remember = (id, name) => {
    if ((names.get(id) ?? '') === (name ?? '')) return;
    if (name) names.set(id, name);
    else names.delete(id);
    events.name?.(id, name);
  };
  function sendProfile() {
    const self = room.selfId();
    if (!self) return;
    const name = myName();
    room.broadcast(room.isHost() ? { type: 'profile', id: self, name } : { type: 'profile', name });
  }
  // 自分の発言を送る。送れなかったときは理由（empty・rate）を返す。
  // 部屋に入っていないときは送らずに offline: true を返す（自分の画面にだけ表示する）
  function sendChat(value) {
    const text = cleanText(value, MAX_TEXT_LENGTH);
    if (!text) return { error: 'empty' };
    const self = room.selfId();
    if (!self || !room.connected()) return { text, name: myName(), offline: true };
    if (!limiter.allow(self)) return { error: 'rate' };
    const name = myName();
    room.broadcast(room.isHost() ? { type: 'chat', id: self, name, text } : { type: 'chat', name, text });
    return { text, name };
  }
  // 受け取ったメッセージがチャットか表示名なら処理して true を返す
  function receive(conn, m) {
    if (m.type !== 'chat' && m.type !== 'profile') return false;
    const host = room.isHost();
    const sender = host ? conn.peer : m.id;
    if (typeof sender !== 'string' || sender === room.selfId() || (host && !room.isMember(sender))) return true;
    if (m.type === 'profile') {
      const name = cleanText(m.name, MAX_NAME_LENGTH);
      remember(sender, name);
      if (host) room.broadcast({ type: 'profile', id: sender, name }, conn.peer);
      return true;
    }
    const chat = validateChat(m);
    if (!chat || (host && !limiter.allow(sender))) return true;
    if (chat.name) remember(sender, chat.name);
    if (host) room.broadcast({ type: 'chat', id: sender, name: chat.name, text: chat.text }, conn.peer);
    events.chat?.(sender, chat);
    return true;
  }
  // 後から参加した人へ、ほかの参加者の表示名を送る（ホストだけ）
  function introduce(conn) {
    if (!room.isHost()) return;
    for (const [id, name] of names) if (id !== conn.peer) room.send(conn, { type: 'profile', id, name });
  }
  return {
    names,
    sendProfile,
    sendChat,
    receive,
    introduce,
    nameOf: (id) => names.get(id),
    forget(id) {
      limiter.forget(id);
      if (names.has(id)) remember(id, '');
    },
    clear() {
      const had = names.size;
      names.clear();
      if (had) events.name?.(null, '');
    }
  };
}
