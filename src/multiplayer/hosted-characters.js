// ホストが動かす、参加者ではない人物（AIの仲間など）。
// 状態は参加者と同じ形式・同じ検査で送受信し、参加者の一覧・人数・アバターの共有には含めない。
// DOM と three.js に依存しない
import { createStateGate } from './state-gate.js';

export const STALE_SECONDS = 3; // 届かなくなった人物を隠すまでの時間

export function createHostedCharacters({ now = () => performance.now() } = {}) {
  const characters = new Map();
  return {
    // read(): ホストで、今の { position, heading, pose, action } を返す。いなければ null
    register(id, read) {
      if (characters.has(id)) throw new Error(`人物 ${id} は登録済みです`);
      const character = { read, gate: createStateGate(), shown: false, state: null, at: 0 };
      characters.set(id, character);
      return {
        // ホストから最後に届いた状態 { p, pose, action, time }。いなければ null
        received: () => (character.state && now() - character.at <= STALE_SECONDS * 1000 ? character.state : null),
        dispose: () => characters.delete(id)
      };
    },
    has: (id) => characters.has(id),
    // ホストが送るもの。prepare(id, 状態) は送る形 { p, pose, action } にする。leave はいなくなった知らせ
    send({ prepare, state, leave }) {
      for (const [id, character] of characters) {
        const current = character.read();
        if (current) {
          const message = prepare(id, current);
          if (character.gate.shouldSend(message, now() / 1000)) state(id, message);
        } else if (character.shown) {
          character.gate.reset();
          leave(id);
        }
        character.shown = Boolean(current);
      }
    },
    // 次の状態を必ず送る（参加者が加わったときなど）
    resend() {
      for (const { gate } of characters.values()) gate.reset();
    },
    receive(id, state) {
      const character = characters.get(id);
      if (character) Object.assign(character, { state, at: now() });
    },
    // 届いた状態を捨てる。id を省くと、すべての人物が対象
    drop(id) {
      for (const [key, character] of characters) if (id === undefined || key === id) character.state = null;
    }
  };
}
