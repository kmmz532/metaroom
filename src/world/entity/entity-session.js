// EntityWorld を複数の参加者で共有する。通信の方式は問わない（到達と順序の保証が前提）。
//
// 操作した参加者（Client）は、操作を送ると同時に同じルールを自分の画面で先に動かす。
// Host の確定した状態が届いたら、そこへ戻してから未確定の入力を順に当て直す。
// 動いている物も操作もない間は、何も送らず計算もしない。ただし、人の位置で始まる規則のため、歩いた分の位置は間隔を空けて送る。
import { isPlain, parentsEnd, TICK, validCounts } from './entity-world.js';

const MAX_ACTIONS = 8;
const MAX_QUEUE = 90;
const BUFFER = 2; // Host が1人分の入力を使い始めるまでに待つ刻み数。到着の揺れを吸収する
const PUBLISH_EVERY = 2; // 状態を送る間隔（刻み）
const MAX_LEAD = 3; // 操作していない Client が、届いた状態より先へ進めておく刻み数
const MAX_SILENCE = 30; // 通信が途切れたとき、届いた状態から推定を続ける刻み数
const ENGAGED_TICKS = 5 / TICK; // 最後の操作から、先に動かし続ける長さ
const JOIN_RETRY = 2 / TICK;
const POSE_EVERY = 0.2 / TICK; // 操作していない Client が、歩いた位置を送る最短の間隔（刻み）
const POSE_STEP = 0.25; // 位置を送り直す移動の量（m）

const finite = (v) => v && ['x', 'y', 'z'].every((axis) => Number.isFinite(v[axis]) && Math.abs(v[axis]) < 1e5);
const validRoom = (room) => room === null || (typeof room === 'string' && room.length > 0 && room.length <= 256);
export const validRide = (ride) => finite(ride?.position) && Number.isFinite(ride.yaw) &&
  typeof ride.id === 'string' && ride.id.length > 0 && ride.id.length <= 256;
const validPose = (pose) => finite(pose?.position) && Number.isFinite(pose.yaw) &&
  (pose.ride === undefined || validRide(pose.ride)) &&
  (pose.room === undefined || validRoom(pose.room)) &&
  pose.points && typeof pose.points === 'object' && Object.keys(pose.points).length <= 16 &&
  Object.values(pose.points).every(finite);
const MAX_REFUSED = 256;
const validAction = (action) => action && (
  (typeof action.spawn === 'string' && (!Object.hasOwn(action, 'room') || validRoom(action.room))) ||
  typeof action.remove === 'string' ||
  (typeof action.id === 'string' && typeof action.name === 'string')
);

export class EntityHost {
  #peers = new Map(); // id → { queue, received, ack, waited, full, refused }
  #sent = new Map(); // 物の id → 最後に送ったデータ（文字列）
  #touched = new Set(); // 最後の送信より後に変わった物の id
  #dirty = true;
  #sinceSent = 0;

  // send(to, message)
  constructor(world, { id, send = () => {} }) {
    Object.assign(this, { world, id, send });
    world.setAuthority(true);
    world.join(id);
    for (const object of world.objects) world.changed.add(object.id);
  }

  // members: 今いる参加者の id。離れた参加者を片付ける
  retain(members) {
    for (const id of this.#peers.keys())
      if (!members.includes(id)) {
        this.#peers.delete(id);
        this.world.leave(id);
        this.#dirty = true;
      }
  }

  // from は通信路が確かめた送信元。番号の飛びは許し、1件を断っても以後の入力は受け付ける
  receive(from, message) {
    if (message?.type === 'join') {
      this.#peers.set(from, { queue: [], received: 0, ack: 0, waited: 0, full: true, refused: [], revealed: new Map() });
      this.world.join(from);
      this.#dirty = true;
      return true;
    }
    const peer = this.#peers.get(from);
    // 位置だけの知らせ。規則が次に動くときに使う
    if (peer && message?.type === 'pose') {
      if (!validPose(message.pose)) return false;
      this.world.join(from, message.pose);
      return true;
    }
    if (!peer || message?.type !== 'input' || !Number.isSafeInteger(message.seq) || message.seq <= peer.received ||
      !validPose(message.pose) || !Array.isArray(message.actions) || message.actions.length > MAX_ACTIONS ||
      !message.actions.every(validAction))
      return false;
    peer.received = message.seq;
    if (peer.queue.length >= MAX_QUEUE) {
      if (peer.refused.length < MAX_REFUSED)
        message.actions.forEach((_action, index) => { peer.refused.push({ seq: message.seq, index, reason: 'object.unavailable' }); });
      return false;
    }
    peer.queue.push(message);
    return true;
  }

  get idle() {
    return !this.#dirty && !this.world.changed.size && !this.world.awake && [...this.#peers.values()].every((peer) => !peer.queue.length);
  }

  step({ pose, actions = [] }) {
    if (!actions.length && this.idle) {
      this.world.join(this.id, pose);
      this.world.elapse(1);
      return [];
    }
    const inputs = [{ player: this.id, pose, actions }];
    const origins = new Map(); // 参加者の操作 → { seq, index }
    for (const [id, peer] of this.#peers) {
      if (!peer.queue.length) { peer.waited = 0; continue; }
      if (peer.waited < BUFFER && peer.queue.length <= BUFFER) { peer.waited++; continue; }
      peer.waited = BUFFER;
      // たまりすぎたら2つずつ使い、遅れを取り戻す
      for (const input of peer.queue.splice(0, peer.queue.length > BUFFER * 3 ? 2 : 1)) {
        inputs.push({ player: id, pose: input.pose, actions: input.actions });
        input.actions.forEach((action, index) => { origins.set(action, { seq: input.seq, index }); });
        peer.ack = input.seq;
      }
    }
    const results = this.world.step(inputs);
    this.world.settle();
    for (const id of [...this.world.changed]) this.world.setRevealed(id, this.world.object(id) ? this.world.revealFor(id, this.id) : null);
    for (const id of this.world.changed) this.#touched.add(id);
    for (const { ok, player, action, reason } of results)
      if (!ok) this.#peers.get(player)?.refused.push({ ...origins.get(action), reason });
    this.#dirty = true;
    this.#sinceSent++;
    if (this.#sinceSent >= PUBLISH_EVERY || !this.world.awake) this.#publish();
    return results.filter((result) => result.player === this.id);
  }

  #publish() {
    this.#sinceSent = 0;
    this.#dirty = false;
    const { world } = this;
    if (!this.#peers.size) return;
    const changed = {};
    const all = {};
    const revealed = new Map([...this.#peers].map(([id]) => [id, {}]));
    const full = [...this.#peers.values()].some((peer) => peer.full);
    for (const { id } of world.objects) {
      if (!full && !this.#touched.has(id) && this.#sent.has(id)) continue;
      const data = world.dataFor(id);
      const text = JSON.stringify(data);
      all[id] = data;
      if (this.#sent.get(id) !== text) changed[id] = data;
      this.#sent.set(id, text);
      for (const [to, peer] of this.#peers) {
        const shown = world.revealFor(id, to), shownText = JSON.stringify(shown);
        if (!shown || peer.revealed.get(id) === shownText) continue;
        peer.revealed.set(id, shownText);
        revealed.get(to)[id] = shown;
      }
    }
    const removed = [...this.#sent.keys()].filter((id) => !world.object(id));
    for (const id of removed) {
      this.#sent.delete(id);
      for (const peer of this.#peers.values()) peer.revealed.delete(id);
    }
    this.#touched.clear();
    const players = world.players.map((player) => player.id);
    for (const [id, peer] of this.#peers) {
      this.send(id, {
        type: 'state', tick: world.tick, random: world.seed, ack: peer.ack,
        counts: world.counts, objects: peer.full ? all : changed, removed, players, refused: peer.refused,
        revealed: revealed.get(id)
      });
      peer.full = false;
      peer.refused = [];
    }
  }
}

export class EntityClient {
  #confirmed = null;
  #pending = []; // Host がまだ使っていない自分の入力
  #fresh = false;
  #seq = 0;
  #deferred = []; // Host の結果を待つ操作 [{ seq, index, resolve }]
  #sinceAction = Infinity;
  #sinceJoin = JOIN_RETRY;
  #sincePose = POSE_EVERY;
  #sentPose = null; // 最後に送った位置と部屋

  // send(message)。onCorrected({ 物の id: 位置の差 }): 先に動かした結果 − 計算し直した結果
  constructor(world, { id, send, onRefused = () => {}, onCorrected = () => {} }) {
    Object.assign(this, { world, id, send, onRefused, onCorrected });
    world.setAuthority(false);
  }
  // 部屋を離れるとき。結果の届かない操作を終わらせる
  dispose() {
    for (const { resolve } of this.#deferred.splice(0)) resolve({ ok: false, reason: 'object.unavailable' });
  }
  get ready() { return this.#confirmed !== null; }
  get pending() { return this.#pending.length; }

  receive(message) {
    if (message?.type !== 'state' || !Number.isSafeInteger(message.tick) || !Number.isInteger(message.random) ||
      !Number.isSafeInteger(message.ack) || message.ack < 0 || message.ack > this.#seq ||
      !isPlain(message.objects) || !validCounts(message.counts) ||
      !Array.isArray(message.removed) || !Array.isArray(message.players) ||
      !message.players.every((id) => typeof id === 'string') ||
      !isPlain(message.revealed) || !Array.isArray(message.refused))
      return false;
    // Logical tick can move backwards when Host restores a saved World. The input
    // acknowledgement is a separate monotonic sequence and must never move backwards.
    if (this.#confirmed && message.ack < this.#confirmed.ack) return false;
    const objects = { ...this.#confirmed?.objects, ...message.objects };
    const revealed = { ...this.#confirmed?.revealed, ...message.revealed };
    for (const id of message.removed) { delete objects[id]; delete revealed[id]; }
    if (!Object.keys(message.objects).every((id) => parentsEnd(objects, id))) return false;
    this.#confirmed = {
      tick: message.tick, random: message.random, ack: message.ack, counts: message.counts, objects, revealed,
      players: Object.fromEntries(message.players.map((id) => [id, null]))
    };
    this.#pending = this.#pending.filter((input) => input.seq > message.ack);
    this.#fresh = true;
    for (const refusal of message.refused) this.onRefused(String(refusal?.reason));
    this.#deferred = this.#deferred.filter(({ seq, index, resolve }) => {
      const refusal = message.refused.find((one) => one?.seq === seq && one.index === index);
      if (!refusal && seq > message.ack) return true;
      resolve(refusal ? { ok: false, reason: String(refusal.reason) } : { ok: true });
      return false;
    });
    return true;
  }
  // 物を後から置いたとき。届いている状態を当てる
  refresh() { if (this.ready) this.#fresh = true; }

  step({ pose, actions = [] }) {
    if (!this.ready) {
      if (this.#sinceJoin++ >= JOIN_RETRY) { this.#sinceJoin = 0; this.send({ type: 'join' }); }
      return actions.map((action) => ({ player: this.id, action, ok: false, reason: 'object.unavailable' }));
    }
    const { world } = this;
    if (this.#fresh) this.#reconcile();
    world.join(this.id, pose);
    this.#sinceAction = actions.length ? 0 : this.#sinceAction + 1;
    const holding = world.objects.some((object) => object.following?.player === this.id);
    const engaged = actions.length || holding || (this.#sinceAction < ENGAGED_TICKS && world.awake);
    this.#sincePose++;
    if (!engaged) {
      this.#sendPose(pose);
      if (world.awake && world.tick - this.#confirmed.tick < MAX_SILENCE) world.step();
      else world.elapse(1);
      return [];
    }
    // 応答が途絶えたら、先に動かすのを止める
    if (this.#pending.length >= MAX_QUEUE)
      return actions.map((action) => ({ player: this.id, action, ok: false, reason: 'object.unavailable' }));
    const input = { type: 'input', seq: ++this.#seq, pose, actions };
    this.#pending.push(input);
    this.#sincePose = 0;
    this.#sentPose = pose?.position ? { ...pose.position, room: pose.room, ride: pose.ride?.id } : null;
    this.send(input);
    return world.step([{ player: this.id, pose, actions }]).map((result, index) => !result.deferred ? result : {
      ...result, later: new Promise((resolve) => { this.#deferred.push({ seq: input.seq, index, resolve }); })
    });
  }

  #sendPose(pose) {
    if (this.#sincePose < POSE_EVERY || !pose?.position) return;
    const { x, y, z } = pose.position, last = this.#sentPose;
    if (last && last.room === pose.room && last.ride === pose.ride?.id && Math.hypot(x - last.x, y - last.y, z - last.z) < POSE_STEP) return;
    this.#sincePose = 0;
    this.#sentPose = { x, y, z, room: pose.room, ride: pose.ride?.id };
    this.send({ type: 'pose', pose: { ...pose, points: {} } });
  }

  #reconcile() {
    const { world } = this;
    const before = new Map(world.objects.map(({ id, position }) => [id, { ...position }]));
    const lead = Math.max(0, Math.min(MAX_LEAD, world.tick - this.#confirmed.tick));
    world.load(this.#confirmed);
    world.loadRevealed(this.#confirmed.revealed);
    if (this.#pending.length)
      for (const { pose, actions } of this.#pending) world.step([{ player: this.id, pose, actions }]);
    else for (let i = 0; i < lead && world.awake; i++) world.step();
    this.#fresh = false;
    world.settle((id) => Object.hasOwn(this.#confirmed.objects, id));
    const corrections = {};
    for (const [id, old] of before) {
      const now = world.object(id)?.position;
      if (!now) continue;
      const difference = { x: old.x - now.x, y: old.y - now.y, z: old.z - now.z };
      if (Math.hypot(difference.x, difference.y, difference.z) > 1e-6) corrections[id] = difference;
    }
    if (Object.keys(corrections).length) this.onCorrected(corrections);
  }
}
