// World を複数の画面で共有する。通信路は send(message) を渡すだけで、方式を問わない（到達・順序の保証が前提）。
//
// Client は操作を送ると同時に、同じルールを自分の World で先に動かす。Host の確定状態が届いたら、
// そこへ戻してから未確定の入力を順に当て直す。結果が同じなら、見た目は何も変わらない。
const MAX_ACTIONS = 8;
const MAX_QUEUE = 90;
const BUFFER = 2; // Host が1人分の入力を使い始めるまでにためる数。到着の揺れを吸収する
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const finite = (v) => v && ['x', 'y', 'z'].every((axis) => Number.isFinite(v[axis]) && Math.abs(v[axis]) < 1e4);
function validPose(pose) {
  return finite(pose?.position) && Number.isFinite(pose.yaw) && pose.points && typeof pose.points === 'object' &&
    Object.keys(pose.points).length <= 16 && Object.values(pose.points).every(finite);
}

export class Host {
  #peers = new Map(); // id → { send, queue, received, ack, sent, buffering }

  constructor(world, { id = 'host', onRefused = () => {} } = {}) {
    this.world = world;
    this.id = id;
    this.onRefused = onRefused;
    world.join(id);
  }

  connect(id, send) {
    if (this.#peers.has(id) || id === this.id) throw new Error(`参加者 ${id} はすでにいます`);
    this.world.join(id);
    this.#peers.set(id, { send, queue: [], received: 0, ack: 0, sent: null, buffering: true });
    this.#publish(id);
  }
  disconnect(id) {
    if (this.#peers.delete(id)) this.world.leave(id);
  }

  // id は通信路が確かめた送信元。本文の自己申告は使わない。
  // 番号の飛びは許す。1件を断っても、それ以後の入力は受け付ける
  receive(id, message) {
    const peer = this.#peers.get(id);
    if (!peer || message?.type !== 'input' || !Number.isSafeInteger(message.seq) || message.seq <= peer.received || !validPose(message.pose) ||
      !Array.isArray(message.actions) || message.actions.length > MAX_ACTIONS || peer.queue.length >= MAX_QUEUE)
      return false;
    peer.received = message.seq;
    peer.queue.push(message);
    return true;
  }

  step({ pose, actions } = {}) {
    const inputs = [{ player: this.id, pose, actions }];
    for (const [id, peer] of this.#peers) {
      if (peer.queue.length >= BUFFER) peer.buffering = false;
      if (peer.queue.length === 0) peer.buffering = true;
      if (peer.buffering) continue;
      // たまりすぎたら2つずつ使い、遅れを取り戻す
      const count = peer.queue.length > BUFFER * 3 ? 2 : 1;
      for (const input of peer.queue.splice(0, count)) {
        inputs.push({ player: id, pose: input.pose, actions: input.actions });
        peer.ack = input.seq;
      }
    }
    const refusals = this.world.step(inputs);
    for (const refusal of refusals) {
      if (refusal.error) console.error(refusal.error);
      if (refusal.player === this.id) this.onRefused(refusal);
    }
    for (const id of this.#peers.keys())
      this.#publish(id, refusals.filter((refusal) => refusal.player === id)
        .map(({ object, name, code }) => ({ object, name, code })));
  }

  // 前回送ったものから変わった物・人だけを送る。初回は全部
  #publish(id, refused = []) {
    const peer = this.#peers.get(id);
    const { tick, random, objects, players } = this.world.save();
    const changed = (now, before) => Object.fromEntries(
      Object.entries(now).filter(([key, value]) => !before || !same(value, before[key])));
    const left = peer.sent ? Object.keys(peer.sent.players).filter((key) => !players[key]) : [];
    peer.send({
      type: 'state', tick, random, ack: peer.ack,
      objects: changed(objects, peer.sent?.objects), players: changed(players, peer.sent?.players), left, refused
    });
    peer.sent = { objects, players };
  }
}

export class Client {
  #confirmed = null;
  #pending = []; // Host がまだ使っていない自分の入力
  #dirty = false;
  #seq = 0;

  // onCorrected(差): 先に動かした結果と確定結果の差。{ 物の id: { x, y, z } }
  constructor(world, { id, send, onRefused = () => {}, onCorrected = () => {} }) {
    Object.assign(this, { world, id, send, onRefused, onCorrected });
  }
  get ready() { return this.#confirmed !== null; }
  get pending() { return this.#pending.length; }

  receive(message) {
    if (message?.type !== 'state') return;
    const base = this.#confirmed ?? { objects: {}, players: {} };
    const players = { ...base.players, ...message.players };
    for (const id of message.left) delete players[id];
    this.#confirmed = {
      tick: message.tick, random: message.random, objects: { ...base.objects, ...message.objects }, players
    };
    this.#pending = this.#pending.filter((input) => input.seq > message.ack);
    this.#dirty = true;
    for (const refusal of message.refused) this.onRefused(refusal);
  }

  step({ pose, actions = [] }) {
    if (!this.ready) return;
    if (this.#dirty) this.#reconcile();
    // 応答が途絶えたら、先に動かすのを止める
    if (this.#pending.length >= MAX_QUEUE) return;
    const input = { type: 'input', seq: ++this.#seq, pose, actions };
    this.#pending.push(input);
    this.send(input);
    this.world.step([{ player: this.id, pose, actions }]);
  }

  #reconcile() {
    const predicted = this.world.tick > 0
      ? new Map(this.world.objects.map((object) => [object.id, { ...object.position }])) : new Map();
    this.world.load(this.#confirmed);
    for (const { pose, actions } of this.#pending) this.world.step([{ player: this.id, pose, actions }]);
    this.#dirty = false;
    const corrections = {};
    for (const [id, before] of predicted) {
      const now = this.world.object(id).position;
      const difference = { x: before.x - now.x, y: before.y - now.y, z: before.z - now.z };
      if (Math.hypot(difference.x, difference.y, difference.z) > 1e-6) corrections[id] = difference;
    }
    if (Object.keys(corrections).length) this.onCorrected(corrections);
  }
}
