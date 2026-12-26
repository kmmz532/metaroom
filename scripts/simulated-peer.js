// 計測用。PeerJS の代わりに読み込み、外部と通信せずに、ページの中で参加者を再現する（measure-sample-browser.mjs の --guests）。
// 参加者は自分の周りを歩き、約15回/秒で状態を送る。届いた後の処理は、本物の参加者と同じ経路を通る
class Emitter {
  #handlers = {};
  on(name, handler) {
    (this.#handlers[name] ??= []).push(handler);
  }
  emit(name, ...args) {
    for (const handler of this.#handlers[name] ?? []) handler(...args);
  }
}

class Guest extends Emitter {
  open = false;
  constructor(peer, metadata) {
    super();
    this.peer = peer;
    this.metadata = metadata;
  }
  send() {}
  close() {
    if (!this.open) return;
    this.open = false;
    clearInterval(this.timer);
    this.emit('close');
  }
}

export class Peer extends Emitter {
  open = false;
  destroyed = false;
  disconnected = false;
  constructor(id) {
    super();
    this.id = id;
    globalThis.simulatedPeer = this;
    setTimeout(() => {
      this.open = true;
      this.emit('open', id);
    });
  }
  // center(): 自分の { x, y, z, room } / models: 参加者に順に割り当てる標準アバターの ID
  addGuests(count, { protocol, center, models }) {
    for (let i = 0; i < count; i++) {
      const guest = new Guest(`guest-${i}`, { protocol });
      this.emit('connection', guest);
      guest.open = true;
      guest.emit('open');
      guest.emit('data', { type: 'avatar-offer', hash: null, mode: 'local', model: models[i % models.length] });
      const phase = (i / count) * Math.PI * 2;
      let seq = 0;
      let travelled = 0;
      let last = performance.now();
      guest.timer = setInterval(() => {
        const now = performance.now();
        travelled += ((now - last) / 1000) * 1.2;
        last = now;
        const { x, y, z, room } = center();
        const radius = 2.2 + (i % 2);
        const angle = phase + travelled / radius;
        guest.emit('data', {
          type: 'state', seq: ++seq, time: now,
          p: [x + Math.sin(angle) * radius, y, z + Math.cos(angle) * radius, angle + Math.PI / 2],
          pose: [0, 0, 0, 0, 1, 0, 0, (travelled * 4.5) % (Math.PI * 2)],
          action: { room, steps: Math.floor((travelled * 4.5) / Math.PI) }
        });
      }, 66);
    }
  }
  connect() {
    throw new Error('計測用の接続は、ホストだけに対応する');
  }
  reconnect() {}
  destroy() {
    this.destroyed = true;
    this.open = false;
  }
}
export default Peer;
