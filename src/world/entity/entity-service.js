// context.entities。物を置き、操作の案内・実行・表示・共有をまとめて受け持つ。
// 通信は connect() に渡された通信路を使う。なければ1人で動く。
import * as THREE from 'three';
import { DEFAULT_REACH, EntityWorld, followPosition, TICK } from './entity-world.js';
import { EntityClient, EntityHost } from './entity-session.js';
import { Motion } from './motion.js';

const LOCAL = 'local';
const MAX_STEPS = 33;

export function createEntityService({ hooks, registries, scene, player: getPlayer, t = (key) => key, notify = () => {}, invalidate = () => {} }) {
  const world = new EntityWorld({ seed: Math.trunc(Math.random() * 0xffffffff) });
  const placed = new Map(); // id → { object, view, motion, label, prompts, dirty }
  const points = new Map(); // 名前 → 自分の体の点を返す関数
  const hand = new THREE.Vector3();
  let transport = null;
  let session = null;
  let role = null;
  let selfId = LOCAL;
  let waiting = 0;
  let queue = []; // [{ action, resolve }]

  // 自分の体の位置と、物が付いて動ける点
  function currentPose() {
    const player = getPlayer();
    if (!player?.group) return null;
    const { position: { x, y, z }, rotation } = player.group;
    const yaw = rotation.y;
    const bone = player.poseContext?.()?.rig?.rightHand;
    if (bone?.isObject3D) bone.getWorldPosition(hand);
    else hand.set(x + Math.sin(yaw) * 0.65, y + 1, z + Math.cos(yaw) * 0.65);
    const own = { rightHand: { x: hand.x, y: hand.y, z: hand.z } };
    for (const [name, read] of points) {
      const at = read();
      if (at) own[name] = { x: at.x, y: at.y, z: at.z };
    }
    return { position: { x, y, z }, yaw, points: own };
  }

  const corrected = (differences) => {
    for (const [id, difference] of Object.entries(differences)) placed.get(id)?.motion.corrected(difference);
  };
  function syncRole() {
    const next = !transport?.isConnected() ? 'solo'
      : transport.isHost() ? `host ${transport.selfId()}` : `guest ${transport.selfId()} ${transport.hostId()}`;
    if (next === role) return;
    role = next;
    for (const { id } of world.players) world.leave(id);
    selfId = next === 'solo' ? LOCAL : transport.selfId();
    session = next.startsWith('guest')
      ? new EntityClient(world, { id: selfId, send: (message) => transport.send(null, message), onRefused: refused, onCorrected: corrected })
      : new EntityHost(world, { id: selfId, send: (to, message) => transport?.send(to, message) });
  }
  const refused = (reason) => notify(t(reason));

  function step() {
    const pose = currentPose() ?? { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: {} };
    const requests = queue.splice(0, 8);
    const results = session.step({ pose, actions: requests.map(({ action }) => action) });
    requests.forEach(({ resolve }, i) => {
      const { ok, reason } = results[i];
      // Client の拒否は、Host の確定した結果で知らせる
      if (!ok && (!(session instanceof EntityClient) || !session.ready)) refused(reason);
      resolve({ ok, ...(reason && { reason }) });
    });
    for (const entry of placed.values()) entry.motion.stepped(entry.object.position);
    for (const id of world.changed) {
      const entry = placed.get(id);
      if (entry) entry.dirty = true;
    }
    if (world.changed.size) invalidate();
    const ids = [...world.changed];
    world.changed.clear();
    for (const id of ids) notifyChange(placed.get(id));
  }
  function notifyChange(entry) {
    if (!entry?.onChange) return;
    const text = JSON.stringify(world.dataFor(entry.object.id));
    if (text === entry.seen) return;
    entry.seen = text;
    try { entry.onChange(entry.object); } catch (error) { console.error(error); }
  }
  hooks.on('simulation:tick', (dt) => {
    if (!placed.size) return;
    syncRole();
    if (session instanceof EntityHost && transport?.isConnected()) session.retain(transport.members());
    waiting = Math.min(waiting + dt, MAX_STEPS * TICK);
    while (waiting >= TICK) { waiting -= TICK; step(); }
  });

  const needsFrame = () => {
    for (const { object, motion, view, dirty } of placed.values())
      if (dirty || object.following || motion.moving || view?.animating()) return true;
    return false;
  };
  hooks.on('frame', (dt) => {
    for (const entry of placed.values()) {
      const { object, motion, view } = entry;
      if (!view) continue;
      const { following } = object;
      if (!entry.dirty && !following && !motion.moving && !view.animating()) continue;
      let position = motion.sample(Math.min(1, waiting / TICK), dt);
      let yaw = object.yaw;
      // 自分が持つ物は、今の手の位置に合わせる
      if (following?.player === selfId) {
        const pose = currentPose();
        const point = pose?.points[following.point];
        if (point) { position = followPosition(point, pose.yaw, following); yaw = pose.yaw; }
      }
      view.position.copy(position);
      view.parent?.worldToLocal(view.position);
      view.rotation.y = yaw;
      view.update(dt);
      // 補間の途中で止めず、最後の位置まで描く
      entry.dirty = motion.moving;
    }
  }, { active: needsFrame });

  registries.register('interactable', 'entities', {
    action() {
      const list = [];
      for (const { id, part, name, spec } of world.actionsFor(selfId)) {
        const { label, prompts, view, object } = placed.get(id);
        if (prompts === false || (typeof prompts === 'function' && !prompts())) continue;
        const { x, y, z } = object.position;
        list.push({
          target: { x, y, z }, name: label ? t(label) : '',
          verb: t(typeof spec.label === 'function' ? spec.label(part) : spec.label ?? name),
          reach: spec.reach ?? DEFAULT_REACH, available: () => view?.parent?.visible !== false,
          run: () => perform(id, name)
        });
      }
      return list;
    }
  });

  // 操作を実行する。自分の画面での結果 { ok, reason? } を返す。
  // ほかの参加者と競合した場合は、後から届く確定した状態に合わせて戻る
  function perform(target, name, value = null) {
    const id = typeof target === 'string' ? target : target?.id;
    if (!placed.has(id)) return Promise.resolve({ ok: false, reason: 'object.unavailable' });
    // 参加中かどうかで結果が変わらないよう、いつも送れる形にしてから渡す
    const action = JSON.parse(JSON.stringify({ id, name, ...(value !== null && { value }) }));
    return new Promise((resolve) => {
      queue.push({ action, resolve });
    });
  }

  return {
    // 物を置く。取り除く関数を返す
    //   state: 最初の状態の上書き（保存した内容の復元など）。参加中の部屋では、届いた状態が優先する
    //   view: ObjectView。parent: 見た目を入れる three.js の親（省略時は scene）
    //   label: 案内に出す名前。prompts: false か、案内を出すかを返す関数
    //   onChange(object): 状態か位置が変わったときに呼ばれる。自分の操作、ほかの参加者の操作、途中参加で
    //     届いた状態を区別しない。見た目のない物で、状態に画面を合わせるために使う
    place(id, object, { position, yaw, state, view = null, parent = scene, label = '', prompts = true, onChange = null } = {}) {
      syncRole();
      world.add(id, object, { position, yaw, state });
      placed.set(id, { object, view, motion: new Motion(object.position), label, prompts, dirty: true,
        onChange, seen: onChange && JSON.stringify(world.dataFor(id)) });
      if (view) {
        parent.add(view);
        view.position.copy(object.position);
        parent.worldToLocal(view.position);
        view.rotation.y = object.yaw;
      }
      session.refresh?.();
      invalidate();
      return () => {
        if (placed.get(id)?.object !== object) return;
        placed.delete(id);
        world.remove(id);
        view?.removeFromParent();
        view?.dispose();
      };
    },
    perform,
    // 自分の体の点を追加する。read(): 世界座標か、使わない間は null。
    // 規則では player.point(name) に付けて動かすか、player.at(name) で位置を読む。取り除く関数を返す
    point(name, read) {
      if (name === 'rightHand' || points.has(name)) throw new Error(`体の点の名前が重複しています: ${name}`);
      points.set(name, read);
      return () => points.delete(name);
    },
    get: (id) => world.object(id),
    // 自分の参加者 id。持ち主の判定に使う
    get selfId() { return selfId; },
    // 通信路をつなぐ。{ isConnected, isHost, selfId, hostId, members, send(to | null, message) }。
    // 受信した内容は、返り値の receive(from, message) に渡す
    connect(next) {
      if (transport) throw new Error('物の共有には、すでに別の通信路がつながっています');
      transport = next;
      return {
        receive(from, message) {
          syncRole();
          return session instanceof EntityClient ? session.receive(message) : session.receive(from, message);
        },
        dispose() { transport = null; syncRole(); }
      };
    },
    // 全部の物の状態。保存と復元に使う
    save: () => world.save(),
    load(saved) {
      if (session instanceof EntityClient) throw new Error('参加中の部屋の状態は、Host だけが復元できます');
      const { players } = world.save();
      world.load({ ...saved, players });
    }
  };
}
