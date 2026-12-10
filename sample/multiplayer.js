// サンプルのマルチプレイ。@metaroom/p2p で部屋をつなぎ、次の3つを共有する。
//   - 参加者の位置と向き（毎秒10回、ホストが中継する）
//   - プラグインが context.shared.define で定義した状態（ランプの点灯など。StateSync で同期する）
//   - チャット（chat プラグインの createChatRelay）
import { createChatRelay } from 'metaroom/plugins/chat/chat-relay.js';
import { createSequenceFilter } from '@metaroom/p2p/links.js';
import { createMemberList } from '@metaroom/p2p/members.js';
import { inviteUrl, normalizeRoomCode, parseInviteHash } from '@metaroom/p2p/room-code.js';
import { createStarSession, peerJsTransport } from '@metaroom/p2p/session.js';
import { StateSync } from '@metaroom/p2p/state-sync.js';
import * as THREE from 'three';

const PROTOCOL = 1;
const SEND_INTERVAL = 0.1;

export function setupMultiplayer({ scene, player, host, t, showToast, elements, chat }) {
  const { code, status, count, create, join, leave, copy } = elements;
  const remotes = new Map(); // 参加者の ID → { mesh, target, yaw }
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
    scene.remove(remote.mesh);
    remote.mesh.geometry.dispose();
    remote.mesh.material.dispose();
    remotes.delete(id);
  }
  function placeRemote(id, p) {
    if (!Array.isArray(p) || p.length !== 4 || !p.every(Number.isFinite)) return;
    let remote = remotes.get(id);
    if (!remote) {
      const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 1.1, 4, 12), new THREE.MeshStandardMaterial({ color: 0x60a5fa }));
      mesh.position.set(p[0], p[1] + 0.8, p[2]);
      scene.add(mesh);
      remote = { mesh, target: new THREE.Vector3() };
      remotes.set(id, remote);
    }
    remote.target.set(p[0], p[1] + 0.8, p[2]);
    remote.mesh.rotation.y = p[3];
  }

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
        if (remote) chat.bubbles.show(sender, message.text, (target) => target.copy(remote.mesh.position).setY(remote.mesh.position.y + 1.1));
      }
    }
  });
  // chat プラグインの入力欄で送信した発言は、フック chat:send で届く
  host.hooks.on('chat:send', (text) => {
    const sent = relay.sendChat(text);
    if (sent.error === 'offline') return chat.overlay.show({ text: t('sample.mp.chatOffline'), kind: 'system' });
    if (sent.error) return;
    chat.overlay.show({ name: t('sample.mp.self'), text: sent.text, kind: 'self' });
  });

  // ---- 受信 ----
  function receive(connection, m) {
    if (stateSync.receive(m, connection.peer, connection)) return;
    if (relay.receive(connection, m)) return;
    if (m.type === 'pose') {
      const sender = session.isHost ? connection.peer : m.id;
      if (!members.has(sender) || !sequences.accept(sender, m.seq)) return;
      placeRemote(sender, m.p);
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
    for (const remote of remotes.values()) remote.mesh.position.lerp(remote.target, Math.min(1, dt * 10));
    elapsed += dt;
    if (elapsed < SEND_INTERVAL || !session.peer?.open || !session.anyOpen()) return;
    elapsed = 0;
    const { x, y, z } = player.position;
    sequence = (sequence + 1) >>> 0;
    const message = { type: 'pose', seq: sequence, p: [x, y, z, player.rotation.y] };
    session.broadcast(session.isHost ? { ...message, id: session.peer.id } : message);
  };
}
