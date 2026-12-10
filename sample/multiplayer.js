// サンプルのマルチプレイ。@metaroom/p2p で部屋をつなぎ、次の4つを共有する。
//   - 参加者の位置・向き・姿勢（歩行・着席・エモートなど。毎秒10回、ホストが中継する）
//   - 読み込んだアバター（@metaroom/avatar で GLB に変換し、分割して送る。ホストが中継する）
//   - プラグインが context.shared.define で定義した状態（ランプの点灯など。StateSync で同期する）
//   - チャット（chat プラグインの createChatRelay）
import { createChatRelay } from 'metaroom/plugins/chat/chat-relay.js';
import { createSequenceFilter } from '@metaroom/p2p/links.js';
import { createMemberList } from '@metaroom/p2p/members.js';
import { inviteUrl, normalizeRoomCode, parseInviteHash } from '@metaroom/p2p/room-code.js';
import { createStarSession, peerJsTransport } from '@metaroom/p2p/session.js';
import { StateSync } from '@metaroom/p2p/state-sync.js';
import { AvatarPool, encodeAvatar } from '@metaroom/avatar/avatar-share.js';
import { applyClothVariants, prepareRemoteAvatar } from '@metaroom/avatar/avatar-remote.js';
import { createDefaultAvatar } from '@metaroom/avatar/avatar-convert.js';
import { acknowledge, createChunkReceiver, sendChunks } from '@metaroom/p2p/chunk-transfer.js';
import { AvatarController } from 'metaroom/avatar/avatar-controller.js';
import * as THREE from 'three';

const PROTOCOL = 2;
const MAX_AVATAR = 64 * 1024 * 1024;
const SEND_INTERVAL = 0.1;

// avatar: createAvatarLoader の戻り値。localPose(): { pose, action }（AvatarController.update に渡す形）
// resolveEmote(id): エモートの定義
export function setupMultiplayer({ scene, player, host, t, showToast, elements, chat, avatar, localPose, resolveEmote }) {
  const { code, status, count, create, join, leave, copy } = elements;
  const remotes = new Map(); // 参加者の ID → { mesh, target, yaw, pose, action, view }
  const sequences = createSequenceFilter();
  let sequence = 0;
  let elapsed = 0;

  // ---- ルーム ----
  const session = createStarSession({
    transport: peerJsTransport({ load: () => import('peerjs') }),
    protocol: PROTOCOL,
    idPrefix: 'metaroom-sample-',
    events: {
      status: (kind, detail = {}) => {
        if (kind === 'hosting') code.value = detail.code;
        status.textContent = t(`sample.mp.status.${kind}`, detail);
        create.disabled = join.disabled = session.isActive;
        leave.disabled = !session.isActive;
        copy.disabled = !(session.isHost && session.peer?.open);
      },
      open: (connection) => {
        if (session.isHost) stateSync.initial(connection);
        stateSync.snapshot();
        relay.introduce(connection);
      },
      message: receive,
      members: (ids) => members.update(ids, session.peer?.id),
      leave: () => {
        stateSync.reset();
        members.reset();
        sequences.clear();
        for (const id of [...remotes.keys()]) removeRemote(id);
        count.textContent = t('sample.mp.count', { count: 0 });
      }
    }
  });

  // ---- 参加者 ----
  const members = createMemberList({
    onJoin: (id) => showToast(t('sample.mp.joined', { name: label(id) })),
    onLeave: (id) => {
      showToast(t('sample.mp.left', { name: label(id) }));
      removeRemote(id);
      relay.forget(id);
      chat.bubbles.remove(id);
    },
    onChange: () => {
      count.textContent = t('sample.mp.count', { count: members.size + 1 });
    }
  });
  const label = (id) => t('sample.mp.member', { id: String(id).slice(-4) });
  function removeRemote(id) {
    const remote = remotes.get(id);
    if (!remote) return;
    setView(remote, null);
    scene.remove(remote.mesh);
    remotes.delete(id);
    receiver.clear((transfer) => transfer.id === id);
  }
  // 姿勢を付けるアバター。共有されたアバターが届くまでは標準のアバターを表示する
  function defaultView() {
    const { root, parts } = createDefaultAvatar();
    return { root, rig: parts, height: 1.6, release: () => root.removeFromParent() };
  }
  function setView(remote, view) {
    remote.view?.release();
    remote.view = view;
    if (!view) return;
    const root = view.actor || view.root;
    remote.mesh.add(root);
    view.controller = new AvatarController({
      root: view.root,
      actor: remote.mesh,
      rig: view.rig,
      height: view.height,
      humanoid: view.humanoid,
      resolveEmote
    });
  }
  function placeRemote(id, m) {
    const p = m.p;
    if (!Array.isArray(p) || p.length !== 4 || !p.every(Number.isFinite)) return;
    let remote = remotes.get(id);
    if (!remote) {
      const mesh = new THREE.Group();
      mesh.position.set(p[0], p[1], p[2]);
      scene.add(mesh);
      remote = { mesh, target: new THREE.Vector3(), pose: null, action: {}, actionAt: 0, hash: null };
      remotes.set(id, remote);
      setView(remote, defaultView());
    }
    remote.target.set(p[0], p[1], p[2]);
    remote.mesh.rotation.y = p[3];
    if (Array.isArray(m.pose) && m.pose.length === 8 && m.pose.every(Number.isFinite)) remote.pose = m.pose;
    if (m.action && typeof m.action === 'object') {
      remote.action = m.action;
      remote.actionAt = performance.now();
    }
    if (typeof m.avatar === 'string' && m.avatar !== remote.hash) wantAvatar(id, remote, m.avatar);
    else if (m.avatar === null && remote.hash) {
      remote.hash = null;
      setView(remote, defaultView());
    }
    if (remote.view?.clothTargets && Array.isArray(m.cloth)) applyClothVariants(remote.view, m.cloth);
    if (remote.view?.partNodes && Array.isArray(m.hidden)) {
      const hidden = new Set(m.hidden);
      for (const [index, node] of remote.view.partNodes) node.visible = !hidden.has(index);
    }
  }

  // ---- アバターの共有 ----
  // 自分のアバターは読み込むたびに GLB に変換し、ハッシュを位置と一緒に送る。
  // ハッシュを受け取った参加者は、まだ持っていなければ送り主に要求する（ホストを経由する）
  const pool = new AvatarPool();
  let mine = null; // { root, hash, bytes } | null（標準のアバター）
  let encoding = null;
  let tried = null;
  const store = new Map(); // ホストが中継するアバター: ハッシュ → bytes
  const jobs = new Map(); // 送信中の転送: <接続先>|<ID>|<ハッシュ> → job
  const receiver = createChunkReceiver({ maxTotal: MAX_AVATAR * 2 });
  async function refreshMine() {
    const root = avatar.root;
    if (!avatar.hasSource(root)) {
      mine = null;
      return;
    }
    // 変換は重いため、部屋に入っている間だけ、アバターごとに1回だけ行う（失敗しても繰り返さない）
    if (mine?.root === root || encoding === root || tried === root || !session.anyOpen()) return;
    encoding = tried = root;
    try {
      const scene = { annotate: avatar.annotateShared, partTargets: avatar.partTargets, clothTargets: avatar.clothVariantTargets };
      const { bytes, hash } = await encodeAvatar(root, 'medium', () => {}, null, scene);
      if (avatar.root === root && bytes.byteLength <= MAX_AVATAR) mine = { root, hash, bytes: new Uint8Array(bytes) };
    } catch (error) {
      console.warn('avatar encode failed', error);
    } finally {
      if (encoding === root) encoding = null;
    }
  }
  function wantAvatar(id, remote, hash) {
    remote.hash = hash;
    if (!/^[a-f0-9]{64}$/.test(hash)) return;
    // 同じアバターをすでに受け取っていれば、それを使う（AvatarPool が共有する）
    if (pool.entries.has(hash)) return useAvatar(id, hash, null);
    if (receiver.has(id + ':' + hash)) return;
    const request = { type: 'avatar-request', id: session.peer.id, owner: id, hash };
    route(request, id);
  }
  async function useAvatar(id, hash, bytes) {
    try {
      const ref = prepareRemoteAvatar(await pool.acquire(hash, bytes?.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
      const remote = remotes.get(id);
      if (!remote || remote.hash !== hash) return ref.release();
      setView(remote, ref);
    } catch (error) {
      console.warn('avatar receive failed', error);
    }
  }
  // メッセージを相手へ送る。ホストは相手へ直接、参加者はホストへ送る（ホストが中継する）
  function route(message, to) {
    const connection = session.isHost ? session.links.get(to) : session.links.values().next().value;
    if (connection?.open) session.send(connection, message);
  }
  // id のアバター（hash）を to へ送る。自分のアバターか、ホストが中継のために持っているもの
  async function sendAvatar(to, id, hash) {
    const bytes = id === session.peer?.id ? (mine?.hash === hash ? mine.bytes : null) : store.get(hash);
    const connection = session.isHost ? session.links.get(to) : session.links.values().next().value;
    if (!bytes || !connection?.open) return;
    const key = connection.peer + '|' + id + '|' + hash;
    if (jobs.has(key)) return;
    const job = { acked: 0 };
    jobs.set(key, job);
    try {
      await sendChunks({
        connection,
        send: session.send,
        prefix: 'avatar',
        base: { id, to, hash },
        bytes,
        job,
        active: () => connection.open && jobs.get(key) === job
      });
    } catch (error) {
      console.warn('avatar send failed', error);
    } finally {
      if (jobs.get(key) === job) jobs.delete(key);
    }
  }
  function receiveAvatar(connection, m) {
    if (typeof m.hash !== 'string' || typeof m.id !== 'string') return true;
    if (m.type === 'avatar-request') {
      const requester = session.isHost ? connection.peer : m.id;
      if (session.isHost && m.owner !== session.peer.id) {
        // 中継する。持っていればそのまま送り、なければ持ち主に要求する
        if (store.has(m.hash)) sendAvatar(requester, m.owner, m.hash);
        else {
          (pendingRequests.get(m.hash) ?? pendingRequests.set(m.hash, new Set()).get(m.hash)).add(requester);
          route({ type: 'avatar-request', id: session.peer.id, owner: m.owner, hash: m.hash }, m.owner);
        }
      } else if (m.owner === session.peer.id) sendAvatar(requester, m.owner, m.hash);
      return true;
    }
    const key = m.id + ':' + m.hash;
    if (m.type === 'avatar-chunk-ack') {
      const job = jobs.get(connection.peer + '|' + m.id + '|' + m.hash);
      if (job) acknowledge(job, m.offset, MAX_AVATAR);
      return true;
    }
    if (m.type === 'avatar-begin') {
      if (!Number.isSafeInteger(m.size) || m.size < 1 || m.size > MAX_AVATAR) return true;
      receiver.begin(key, m.size, { id: m.id, hash: m.hash });
      return true;
    }
    if (m.type === 'avatar-chunk') {
      const result = receiver.chunk(key, m.offset, m.bytes);
      if (!result) return true;
      if (result.ack) session.send(connection, { type: 'avatar-chunk-ack', id: m.id, hash: m.hash, offset: result.transfer.offset });
      if (!result.done) return true;
      const bytes = result.transfer.bytes;
      if (session.isHost) {
        store.set(m.hash, bytes);
        for (const requester of pendingRequests.get(m.hash) || []) sendAvatar(requester, m.id, m.hash);
        pendingRequests.delete(m.hash);
      }
      if (remotes.get(m.id)?.hash === m.hash) useAvatar(m.id, m.hash, bytes);
      return true;
    }
    return false;
  }
  const pendingRequests = new Map();

  // ---- 共有状態（プラグインが定義したもの） ----
  const stateSync = new StateSync({
    broadcast: session.broadcast,
    send: session.send,
    isHost: () => session.isHost,
    isConnected: () => !!session.peer?.open && session.anyOpen()
  });
  for (const key of host.shared.keys()) stateSync.register(key, host.shared.get(key));

  // ---- チャット ----
  const relay = createChatRelay({
    room: {
      selfId: () => (session.peer?.open ? session.peer.id : null),
      isHost: () => session.isHost,
      connected: () => session.links.size > 0,
      isMember: (id) => members.has(id),
      broadcast: session.broadcast,
      send: session.send
    },
    myName: () => '',
    events: {
      chat: (sender, message) => {
        chat.overlay.show({ name: label(sender), text: message.text });
        const remote = remotes.get(sender);
        if (remote)
          chat.bubbles.show(sender, message.text, (target) =>
            target.copy(remote.mesh.position).setY(remote.mesh.position.y + (remote.view?.height || 1.6) + 0.3)
          );
      }
    }
  });
  // chat プラグインの入力欄で送信した発言は、フック chat:send で届く
  host.hooks.on('chat:send', (text) => {
    const sent = relay.sendChat(text);
    if (sent.error) return;
    // 部屋に入っていなくても、自分の画面には表示する
    chat.overlay.show({ name: t('sample.mp.self'), text: sent.text, kind: 'self' });
    chat.bubbles.show('self', sent.text, (target) => target.copy(player.position).setY(player.position.y + (avatar.height || 1.6) + 0.3));
  });

  // ---- 受信 ----
  function receive(connection, m) {
    if (stateSync.receive(m, connection.peer, connection)) return;
    if (relay.receive(connection, m)) return;
    if (typeof m.type === 'string' && m.type.startsWith('avatar-')) {
      // ホストは、自分宛てでない転送を宛先へ中継する
      if (session.isHost && m.to && m.to !== session.peer.id && m.type !== 'avatar-request') return route(m, m.to);
      if (session.isHost && m.type === 'avatar-chunk-ack' && m.to) return route(m, m.to);
      receiveAvatar(connection, m);
      return;
    }
    if (m.type === 'pose') {
      const sender = session.isHost ? connection.peer : m.id;
      if (!members.has(sender) || !sequences.accept(sender, m.seq)) return;
      placeRemote(sender, m);
      if (session.isHost) session.broadcast({ ...m, id: sender }, connection.peer);
    }
  }

  // ---- 画面の操作 ----
  create.addEventListener('click', () => session.start(true));
  join.addEventListener('click', () => session.start(false, normalizeRoomCode(code.value)));
  leave.addEventListener('click', () => session.leave());
  copy.addEventListener('click', async () => {
    await navigator.clipboard?.writeText(inviteUrl(location, code.value));
    showToast(t('sample.mp.copied'));
  });
  leave.disabled = copy.disabled = true;
  count.textContent = t('sample.mp.count', { count: 0 });
  status.textContent = t('sample.mp.status.idle');
  // 招待リンク（#join=コード）から開いたときは、そのまま参加する
  const invited = parseInviteHash(location.hash);
  if (invited) {
    history.replaceState(null, '', location.pathname + location.search);
    code.value = invited;
    session.start(false, invited);
  }

  // 毎フレーム呼ぶ。自分の位置を送り、参加者の位置を補間する
  return function update(dt) {
    stateSync.tick();
    refreshMine();
    for (const remote of remotes.values()) {
      remote.mesh.position.lerp(remote.target, Math.min(1, dt * 10));
      const age = (performance.now() - remote.actionAt) / 1000;
      remote.view?.controller?.update(dt, { pose: remote.pose, action: remote.action, actionAge: age });
      for (const material of remote.view?.animatedMaterials || []) material.update(dt);
    }
    elapsed += dt;
    if (elapsed < SEND_INTERVAL || !session.peer?.open || !session.anyOpen()) return;
    elapsed = 0;
    const { x, y, z } = player.position;
    sequence = (sequence + 1) >>> 0;
    const { pose, action } = localPose();
    const message = {
      type: 'pose',
      seq: sequence,
      p: [x, y, z, player.rotation.y],
      pose,
      action,
      avatar: mine?.hash ?? null,
      cloth: mine ? avatar.clothVariantIndices() : undefined,
      hidden: mine ? avatar.hiddenParts() : undefined
    };
    session.broadcast(session.isHost ? { ...message, id: session.peer.id } : message);
  };
}
