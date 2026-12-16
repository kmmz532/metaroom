// マルチプレイ。@metaroom/p2p で部屋をつなぎ、次のものを参加者と共有する。
//   - 参加者の位置・向き・姿勢・動作（変化がある間は毎秒15回、ない間は毎秒2回。ホストが中継する）
//   - アバター（@metaroom/avatar で GLB に変換し、分割して送る。Private は暗号化する。共有の設定は保存する）
//   - プラグインが context.shared.define で定義した状態（StateSync）と、同時に1人だけが操作するためのロック
//   - 表示名とチャット（chat プラグインの createChatRelay）・画面共有
//
// options
//   host: プラグインのホスト / t(key, params): 翻訳
//   scene・camera・player: three.js のシーン・カメラ・プレイヤーのオブジェクト
//   avatar: createAvatarLoader の戻り値（root・height・hasSource・sourceIdentity・annotateShared・partTargets・
//           clothVariantTargets・clothVariantIndices・hiddenParts）
//   localState(): 自分の { pose, action }。pose は [着席, しゃがみ, 深いしゃがみ, 伏せ, 歩行, 走行, 全力, 歩行の位相]、
//                 action は { steps, id, params, t, blend, floor, tuck, blink, blinkClock, expression, look, hands, face }
//   isSharedEmote(id): 共有してよいエモートか / createController(ref): 参加者のアバターの AvatarController を作る（省略可）
//   playFootstep(run, side, spatial): 参加者の足音を鳴らす（省略可。フック multiplayer:footstep でも知らせる）
//   chat: { show({ name, text, kind }), bubble(id, text, head), removeBubble(id) } チャットの表示
//   ui: { isOpen(), open(), close() } パネルを開いている間の扱い / toolbar: パネルを開くボタンを置く要素
//   idPrefix: PeerJS の ID の接頭辞 / protocol: 通信形式の版（既定は state-codec の PROTOCOL_VERSION）
//   nameStorageKey・sharePreferenceKey: 表示名・アバターの共有設定の保存先
//   maxRemotes: 表示する参加者の上限 / bounds: 受け付ける位置の範囲 { x, yMin, yMax, z }
//
// フック
//   multiplayer:action（書き換え）: 送る自分の動作。プラグインが項目を足す（持ち運んでいる物など）
//   multiplayer:receive-action（書き換え）: 届いた動作の検証済みの値（clean, raw, id）。足した項目を検証して加える
//   multiplayer:remotes（通知）: 毎フレーム、参加者の一覧（[{ id, position, heading, action, actionAt, overrides }]）と dt。
//                              overrides に入れた項目は、アバターの姿勢を付けるときの動作に重ねる
//   multiplayer:remote-visible（判定）: 毎フレーム、参加者（multiplayer:remotes の一覧の 1 件）を表示するか。false で隠す
//   multiplayer:leave（通知）: 部屋を離れたとき / multiplayer:names（通知）: 表示名が変わったとき
//   multiplayer:screen（通知）: 画面共有が届いたとき（{ stream, id }）
//   multiplayer:footstep（通知）: 参加者が足を着いたとき（run, side, spatial）
//   multiplayer:send（通知）を受け取り、出来事（name, data）を参加者に送る。data は JSON にできる小さな値
//   multiplayer:event（通知）: 参加者から出来事が届いたとき（name, data, { id, spatial(position) }）。
//                             spatial は位置から、聞く人に対する音量と左右（{ gain, pan }）を求める
//   chat:send（通知）を受け取り、発言を送る / chat:receive（書き換え）で届いた発言を書き換える
//
// 共有状態の spec に lock: true を指定すると、ロックを持っている参加者だけが書き換えられる
import { getLocalBlinkClock, validateBlinkClock } from '@metaroom/avatar/avatar-expression.js';
import { applyClothVariants, prepareRemoteAvatar } from '@metaroom/avatar/avatar-remote.js';
import {
  AVATAR_MEMORY_BUDGET,
  AvatarPool,
  COMPACT_AVATAR_LIMITS,
  LOW_MEMORY_AVATAR_DEVICE,
  MAX_AVATAR_BYTES,
  borrowLocalAvatar as borrowAvatar,
  decryptAvatar,
  encodeAvatar as encodeSharedAvatar,
  encryptAvatar
} from '@metaroom/avatar/avatar-share.js';
import { acknowledge, CHUNK_SIZE, createChunkReceiver, sendChunks } from '@metaroom/p2p/chunk-transfer.js';
import { createSequenceFilter } from '@metaroom/p2p/links.js';
import { createMemberList } from '@metaroom/p2p/members.js';
import { inviteUrl as roomInviteUrl, normalizeRoomCode, parseInviteHash } from '@metaroom/p2p/room-code.js';
import { createScreenShare } from '@metaroom/p2p/screen-share.js';
import { createStarSession, peerJsTransport } from '@metaroom/p2p/session.js';
import { SharedLocks } from '@metaroom/p2p/shared-locks.js';
import { StateSync } from '@metaroom/p2p/state-sync.js';
import * as THREE from 'three';
import { AvatarController } from '../../avatar/avatar-controller.js';
import { createAvatarLod, setAvatarBounds } from '../../avatar/avatar-lod.js';
import {
  matchSharePreference,
  readSharePreference,
  writeSharePreference
} from '../../multiplayer/avatar-share-preference.js';
import { nextRemoteFootstep, spatialFootstep } from '../../multiplayer/remote-footsteps.js';
import { decodeState, encodeState, PROTOCOL_VERSION } from '../../multiplayer/state-codec.js';
import { compactAction, createStateGate } from '../../multiplayer/state-gate.js';
import { createChatRelay } from '../chat/chat-relay.js';
import { cleanText, loadName, MAX_NAME_LENGTH, saveName } from '../chat/chat-text.js';

export function createMultiplayer({
  host,
  t,
  scene,
  camera,
  player: playerGroup,
  avatar,
  localState,
  isSharedEmote = () => false,
  createController = (ref) =>
    new AvatarController({
      root: ref.root,
      actor: ref.actor || ref.root,
      rig: ref.rig,
      height: ref.height,
      humanoid: ref.humanoid
    }),
  playFootstep = () => {},
  chat = {},
  ui = { isOpen: () => false, open() {}, close() {} },
  toolbar = null,
  idPrefix = 'metaroom-',
  protocol = PROTOCOL_VERSION,
  nameStorageKey = 'metaroom:player-name',
  sharePreferenceKey = 'metaroom:avatar-sharing:v1',
  maxRemotes = 7,
  bounds = { x: 12, yMin: -1, yMax: 5, z: 12 }
}) {
  const { hooks, shared } = host;
  const avatarScene = {
    annotate: avatar.annotateShared,
    partTargets: avatar.partTargets,
    clothTargets: avatar.clothVariantTargets
  };
  const encodeAvatar = (root, quality, onProgress, limits) =>
    encodeSharedAvatar(root, quality, onProgress, limits, avatarScene);
  const borrowLocalAvatar = (source) => borrowAvatar(source, avatar.annotateShared);
  const showChatMessage = (message) => chat.show?.(message);
  const showChatBubble = (id, text, head) => chat.bubble?.(id, text, head);
  const removeChatBubble = (id) => chat.removeBubble?.(id);
  let elapsed = 0,
    offerElapsed = 0;
  const stateGate = createStateGate();
  const lod = createAvatarLod(camera);
  // 接続の開始・切断・再接続とホストの中継は @metaroom/p2p の createStarSession が扱う。
  // 位置などの状態は混雑した接続へは送らない
  const session = createStarSession({
    transport: peerJsTransport({ load: () => import('peerjs') }),
    protocol,
    idPrefix,
    decode: decodeState,
    encode: (msg) => (msg.type === 'state' ? encodeStateFallback(msg) : msg),
    droppable: (msg) => msg.type === 'state',
    events: {
      status: showSessionStatus,
      open: onLinkOpen,
      message: onLinkMessage,
      close: onLinkClose,
      members: (ids) => updateMembers(ids),
      call: (c, p) => screens.receive(c, p),
      leave: resetRoom
    }
  });
  const links = session.links,
    remotes = new Map();
  const sharedLocks = new SharedLocks({
    broadcast,
    sendHost: (m) => broadcast(m),
    isHost: () => session.isHost,
    self: () => (session.peer?.open ? session.peer.id : null)
  });
  const stateSync = new StateSync({
    broadcast,
    send,
    isHost: () => session.isHost,
    // lock: true の状態はロックを持つ参加者だけが、それ以外はロックがないかロックを持つ参加者が書き換えられる
    authorize: (key, sender) =>
      shared.get(key)?.lock
        ? sharedLocks.owner(key) === sender
        : !sharedLocks.owner(key) || sharedLocks.owner(key) === sender,
    isConnected: () => !!session.peer?.open && session.anyOpen()
  });
  const pool = new AvatarPool(),
    avatarRefs = new Map(),
    offers = new Map(),
    pending = new Map(),
    failedAvatars = new Map();
  const decodingAvatars = new Map();
  let localAvatar = null,
    avatarGeneration = 0,
    approvedRoot = null,
    observedRoot = null;
  let approvedChoice = null,
    preferenceRevision = 0,
    restoreChecked = false;
  let encodingAvatar = false,
    encodingAttempt = -1;
  // 共有状態は、持ち主のプラグインが context.shared.define で定義する。後から定義されたものも、毎フレーム登録する
  const registeredKeys = new Set();
  function registerSharedStates() {
    for (const key of shared.keys()) {
      if (registeredKeys.has(key)) continue;
      registeredKeys.add(key);
      stateSync.register(key, shared.get(key));
    }
  }
  // ほかの参加者が座っている椅子か（腰を下ろした参加者が、座面の近くにいるか）
  function isSeatOccupied(seat) {
    for (const r of remotes.values()) {
      const sit = r.renderPose?.[0] ?? r.pose?.[0] ?? 0;
      if (sit > 0.3 && Math.hypot(r.mesh.position.x - seat.x, r.mesh.position.z - (seat.wz ?? seat.z)) < 0.45)
        return true;
    }
    return false;
  }
  const CHUNK = CHUNK_SIZE,
    // アバターの転送は位置などの状態と同じ通信路を通るため、送信待ちを少なく保ち、状態の送信を妨げない
    AVATAR_WINDOW_CHUNKS = 8,
    AVATAR_BUFFER_LIMIT = 64 * 1024,
    MAX_RECEIVING_BYTES = LOW_MEMORY_AVATAR_DEVICE ? COMPACT_AVATAR_LIMITS.maxBytes + 16 : 256 * 1024 * 1024;
  let receiveAvatars = true;
  function avatarProgress(message) {
    panel.querySelector('[data-avatar-progress]').textContent = message;
  }
  // 受信中のアバター。分割した受信と時間切れは @metaroom/p2p の createChunkReceiver が扱う
  const receiver = createChunkReceiver({
    chunkSize: CHUNK,
    maxTotal: MAX_RECEIVING_BYTES,
    onTimeout: (transfer) => {
      pending.delete(transfer.id);
      avatarProgress(t('multiplayer.receive.timeout'));
    }
  });
  function clearTransfers(id) {
    receiver.clear((transfer) => transfer.id === id);
  }
  function transferKey(m) {
    return m.id + ':' + m.hash;
  }
  function nextHop(to) {
    return session.isHost ? links.get(to) : links.values().next().value;
  }
  const avatarUploads = new Map(),
    MAX_UPLOADS = 2;
  const uploadQueue = [];
  function drainUploads() {
    while (avatarUploads.size < MAX_UPLOADS && uploadQueue.length) {
      const { id, hash, compact } = uploadQueue.shift();
      if (members.has(id) && localAvatar?.hash === hash)
        startUpload(id, hash, compact).catch((error) => {
          avatarProgress(t('multiplayer.send.failed', { error: String(error?.message || error) }));
          if (session.peer?.open) routeAvatar({ type: 'avatar-failed', id: session.peer.id, to: id, hash });
        });
    }
  }
  async function startUpload(id, hash, compact = false) {
    if (avatarUploads.has(id) || localAvatar?.hash !== hash) return;
    const a = localAvatar,
      job = { hash, acked: 0 };
    avatarUploads.set(id, job);
    try {
      let variant = a;
      if (
        compact &&
        (a.bytes.byteLength > COMPACT_AVATAR_LIMITS.maxBytes || a.estimated > COMPACT_AVATAR_LIMITS.maxDecoded)
      ) {
        const root = approvedRoot;
        if (!root || root !== avatar.root) throw Error(t('multiplayer.avatar.changed'));
        routeAvatar({ type: 'avatar-wait', id: session.peer.id, to: id, hash });
        if (!a.compactPromise)
          a.compactPromise = encodeAvatar(
            root,
            'low',
            (size) => {
              if (localAvatar !== a || root !== avatar.root) throw Error(t('multiplayer.cancelled'));
              avatarProgress(t('multiplayer.compact.progress', { size }));
            },
            COMPACT_AVATAR_LIMITS
          ).catch((error) => {
            a.compactPromise = null;
            throw error;
          });
        variant = await a.compactPromise;
      }
      if (localAvatar !== a || avatarUploads.get(id) !== job) return;
      const payload = a.mode === 'private' ? await encryptAvatar(variant.bytes) : { bytes: variant.bytes };
      payload.hash = variant.hash;
      if (localAvatar === a && avatarUploads.get(id) === job) await sendAvatarChunks(id, a, payload, job);
    } finally {
      if (avatarUploads.get(id) === job) avatarUploads.delete(id);
      drainUploads();
    }
  }
  function cancelUpload(id, hash) {
    if (avatarUploads.get(id)?.hash === hash) avatarUploads.delete(id);
    for (let i = uploadQueue.length - 1; i >= 0; i--)
      if (uploadQueue[i].id === id && uploadQueue[i].hash === hash) uploadQueue.splice(i, 1);
    drainUploads();
  }
  async function sendAvatarChunks(to, a, payload, job) {
    const c = nextHop(to);
    if (!c?.open) return;
    const bytes = new Uint8Array(payload.bytes);
    const done = await sendChunks({
      connection: c,
      send,
      prefix: 'avatar',
      base: { id: session.peer.id, to, hash: a.hash },
      begin: { payloadHash: payload.hash, iv: payload.iv, key: payload.key },
      bytes,
      job,
      active: () => c.open && localAvatar === a && avatarUploads.get(to) === job && members.has(to),
      chunkSize: CHUNK,
      windowChunks: AVATAR_WINDOW_CHUNKS,
      bufferLimit: AVATAR_BUFFER_LIMIT,
      onProgress: (ratio) => avatarProgress(t('multiplayer.send.progress', { percent: Math.floor(ratio * 100) }))
    });
    if (done) avatarProgress(t('multiplayer.send.acked'));
  }
  // 参加者の一覧（自分を除く）は @metaroom/p2p の createMemberList が扱う
  const members = createMemberList({
    onLeave: (id) => {
      systemMessage(t('multiplayer.member.left', { name: memberLabel(id) }));
      screens.close(id);
      remove(id);
    },
    // 表示名は接続の直後に届くため、少し待ってから知らせる
    onJoin: (id) =>
      setTimeout(() => {
        if (members.has(id)) systemMessage(t('multiplayer.member.joined', { name: memberLabel(id) }));
      }, 1500),
    onChange: () => {
      panel.querySelector('[data-count]').textContent = t('multiplayer.count', { count: members.size + 1 });
      for (const id of members) screens.call(id);
    }
  });
  // 画面共有は @metaroom/p2p の createScreenShare が扱う。届いた画面はモニターへイベントで渡す
  const screens = createScreenShare({
    peer: () => session.peer,
    isMember: (id) => members.has(id),
    onStream: (stream, id) => hooks.emit('multiplayer:screen', { stream, id })
  });
  function updateMembers(ids) {
    members.update(ids, session.peer?.id);
  }
  function shareScreen(stream) {
    screens.share(stream, [...members]);
  }
  // 部屋に入っていて、ほかの参加者とつながっているか
  function isConnected() {
    return !!session.peer?.open && session.anyOpen();
  }
  const panel = document.createElement('dialog');
  panel.className = 'game-dialog';
  panel.dataset.kind = 'multiplayer';
  panel.setAttribute('aria-label', t('multiplayer.title'));
  // 文言は言語ファイル（lang/）から入れる。属性にも入れるため、記号を文字参照にする
  const tx = (key, params) =>
    t(key, params).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  panel.innerHTML = `<h2>${tx('multiplayer.title')}</h2><div class="game-dialog-content multiplayer-form"><p data-count>${tx('multiplayer.count', { count: 0 })}</p><p data-status role="status">${tx('multiplayer.status.idle')}</p><label>${tx('multiplayer.panel.code')}</label><div class="multiplayer-row"><input aria-label="${tx('multiplayer.panel.code')}" autocomplete="off" maxlength="8" autocapitalize="characters" placeholder="${tx('multiplayer.panel.codePlaceholder')}"><button class="btn" data-copy>${tx('multiplayer.panel.copy')}</button><button class="btn" data-qr aria-expanded="false">QR</button></div><div class="multiplayer-qr" data-qr-box hidden></div><div class="multiplayer-row"><button class="btn btn-blue" data-host>${tx('multiplayer.panel.host')}</button><button class="btn" data-join>${tx('multiplayer.panel.join')}</button><button class="btn btn-slate" data-leave>${tx('multiplayer.panel.leave')}</button></div><label>${tx('multiplayer.panel.name')}</label><div class="multiplayer-row"><input data-name aria-label="${tx('multiplayer.panel.name')}" autocomplete="nickname" maxlength="${MAX_NAME_LENGTH}" placeholder="${tx('multiplayer.panel.namePlaceholder')}"></div><label>${tx('multiplayer.panel.avatar')}</label><div class="multiplayer-row"><select data-avatar aria-label="${tx('multiplayer.panel.avatar')}"><option value="local">${tx('multiplayer.panel.avatar.local')}</option><option value="private">${tx('multiplayer.panel.avatar.private')}</option><option value="public">${tx('multiplayer.panel.avatar.public')}</option></select><button class="btn" data-apply>${tx('multiplayer.panel.apply')}</button></div><label>${tx('multiplayer.panel.quality')}</label><div class="multiplayer-row"><select data-quality aria-label="${tx('multiplayer.panel.quality')}"><option value="original">${tx('multiplayer.quality.original')}</option><option value="high">${tx('multiplayer.panel.quality.high')}</option><option value="medium" selected>${tx('multiplayer.panel.quality.medium')}</option><option value="low">${tx('multiplayer.panel.quality.low')}</option></select></div><p data-avatar-progress role="status"></p><button class="btn" data-avatar-cancel>${tx('multiplayer.panel.avatarStop')}</button></div><div class="game-dialog-actions"><button class="btn" data-close>${tx('multiplayer.panel.close')}</button></div>`;
  document.body.append(panel);

  // ------------------------------------------
  // 表示名とチャット
  // ------------------------------------------
  const nameInput = panel.querySelector('[data-name]');
  const NAME_STORAGE_KEY = nameStorageKey;
  const SHARE_PREFERENCE_KEY = sharePreferenceKey;
  nameInput.value = loadName(localStorage, NAME_STORAGE_KEY);
  const myName = () => cleanText(nameInput.value, MAX_NAME_LENGTH);
  // 画面共有の選択などで使用する、参加者の表示名（未設定なら ID の先頭）
  function memberLabel(id) {
    return relay.nameOf(id) || t('multiplayer.member.unnamed', { id: String(id).slice(0, 8) });
  }
  function appendChat(label, text, self = false) {
    showChatMessage({ name: label, text, kind: self ? 'self' : 'chat' });
  }
  const systemMessage = (text) => showChatMessage({ text, kind: 'system' });
  // 吹き出しを出す頭の上の位置。共有アバターがあればその高さ、なければ標準の高さを使用する
  const BUBBLE_GAP = 0.28;
  const remoteHead = (id) => (target) => {
    const r = remotes.get(id);
    if (!r) return null;
    const height = avatarRefs.get(id)?.height ?? avatar.height;
    return target.set(r.mesh.position.x, r.mesh.position.y - 0.72 + height + BUBBLE_GAP, r.mesh.position.z);
  };
  const selfHead = (target) =>
    target.set(playerGroup.position.x, playerGroup.position.y + avatar.height + BUBBLE_GAP, playerGroup.position.z);
  // 表示名とチャットの中継は chat プラグインの createChatRelay が扱う
  const relay = createChatRelay({
    room: {
      selfId: () => (session.peer?.open ? session.peer.id : null),
      isHost: () => session.isHost,
      connected: () => links.size > 0,
      isMember: (id) => members.has(id),
      broadcast,
      send
    },
    myName,
    events: {
      name: () => hooks.emit('multiplayer:names'),
      chat: (sender, chat) => {
        // プラグインはフック chat:receive で発言を書き換えられる。null を返すと表示しない
        const shown = hooks.applyFilters('chat:receive', { name: memberLabel(sender), text: chat.text }, sender);
        if (!shown) return;
        appendChat(shown.name, shown.text);
        showChatBubble(sender, shown.text, remoteHead(sender));
      }
    }
  });
  const sendProfile = () => relay.sendProfile();
  nameInput.addEventListener('change', () => {
    saveName(localStorage, nameInput.value, NAME_STORAGE_KEY);
    nameInput.value = myName() || '';
    sendProfile();
  });
  // チャットの入力欄で送信された発言（フック chat:send）を送る
  // 部屋に入っていなくても、自分の画面には表示する
  const CHAT_ERRORS = {
    rate: 'multiplayer.chat.rate'
  };
  hooks.on('chat:send', (detail) => {
    const sent = relay.sendChat(detail);
    if (sent.error) {
      if (CHAT_ERRORS[sent.error]) systemMessage(t(CHAT_ERRORS[sent.error]));
      return;
    }
    appendChat(sent.name || t('multiplayer.chat.self'), sent.text, true);
    showChatBubble('self', sent.text, selfHead);
  });
  const input = panel.querySelector('input'),
    status = panel.querySelector('[data-status]');
  const button = document.createElement('button');
  button.className = 'btn';
  button.innerHTML = '<i class="icon fa-solid fa-users" aria-hidden="true"></i><span></span>';
  button.querySelector('span').textContent = t('multiplayer.button');
  toolbar?.append(button);
  function openPanel() {
    if (ui.isOpen() || panel.open) return false;
    document.exitPointerLock?.();
    ui.open();
    panel.showModal();
    return true;
  }
  button.onclick = openPanel;
  panel.addEventListener('close', () => ui.close());
  panel.querySelector('[data-close]').onclick = () => panel.close();
  function refreshConnectionUi() {
    const active = session.isActive;
    for (const key of ['host', 'join']) panel.querySelector('[data-' + key + ']').disabled = active;
    panel.querySelector('[data-leave]').disabled = !active;
    const canInvite = session.isHost && session.peer?.open;
    panel.querySelector('[data-copy]').disabled = panel.querySelector('[data-qr]').disabled = !canInvite;
    if (!canInvite) showQr(false);
    input.readOnly = active;
  }
  const say = (s) => {
    status.textContent = s;
    refreshConnectionUi();
  };
  refreshConnectionUi();
  // 招待リンク：開くとこのページでルームに参加する（#join=招待コード）
  const inviteUrl = () => roomInviteUrl(location, input.value);
  panel.querySelector('[data-copy]').onclick = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl());
      say(t('multiplayer.invite.copied'));
    } catch {
      input.select();
    }
  };
  // 招待リンクの QR コード。ライブラリは初めて表示するときに読み込む
  // 接続の表示を更新する処理（refreshConnectionUi）から先に呼ばれるため、要素はその都度取り出す
  function showQr(visible) {
    panel.querySelector('[data-qr-box]').hidden = !visible;
    panel.querySelector('[data-qr]').setAttribute('aria-expanded', String(visible));
  }
  const qrBox = panel.querySelector('[data-qr-box]');
  const qrButton = panel.querySelector('[data-qr]');
  qrButton.onclick = async () => {
    if (!qrBox.hidden) return showQr(false);
    try {
      const { default: qrcode } = await import('qrcode-generator');
      const qr = qrcode(0, 'M');
      qr.addData(inviteUrl());
      qr.make();
      qrBox.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      qrBox.firstElementChild.setAttribute('aria-label', t('multiplayer.invite.qrLabel'));
      showQr(true);
    } catch {
      say(t('multiplayer.invite.qrFailed'));
    }
  };
  // 相手から受け取るアバターを片付ける（相手が共有をやめた・変えたとき）。自分が相手へ送っている分は続ける
  function releaseIncomingAvatar(id) {
    if (pending.has(id) && session.peer?.open)
      routeAvatar({ type: 'avatar-cancel', id: session.peer.id, to: id, hash: pending.get(id) });
    clearTransfers(id);
    avatarRefs.get(id)?.release();
    avatarRefs.delete(id);
    offers.delete(id);
    pending.delete(id);
    failedAvatars.delete(id);
  }
  // 相手とのアバターのやり取りをすべて片付ける（退出・共有の停止のとき）
  function releaseAvatar(id) {
    const upload = avatarUploads.get(id);
    if (upload) cancelUpload(id, upload.hash);
    for (let i = uploadQueue.length - 1; i >= 0; i--) if (uploadQueue[i].id === id) uploadQueue.splice(i, 1);
    releaseIncomingAvatar(id);
  }
  function remove(id) {
    removeChatBubble(id);
    releaseAvatar(id);
    relay.forget(id);
    const r = remotes.get(id);
    if (!r) return;
    scene.remove(r.mesh);
    r.mesh.geometry.dispose();
    r.mesh.material.dispose();
    remotes.delete(id);
  }
  const SESSION_STATUS = {
    preparing: () => t('multiplayer.status.preparing'),
    hosting: ({ code }) => {
      input.value = code;
      return t('multiplayer.status.hosting');
    },
    joining: () => t('multiplayer.status.joining'),
    connected: ({ links }) => t('multiplayer.status.connected', { links }),
    reconnecting: () => t('multiplayer.status.reconnecting'),
    rejoin: () => t('multiplayer.status.rejoin'),
    'need-code': () => t('multiplayer.status.needCode'),
    error: ({ type }) => t('multiplayer.status.error', { type }),
    'load-failed': () => t('multiplayer.status.loadFailed'),
    protocol: () => t('multiplayer.status.protocol'),
    idle: () => t('multiplayer.status.idle')
  };
  function showSessionStatus(kind, detail = {}) {
    say(SESSION_STATUS[kind]?.(detail) ?? kind);
  }
  const leave = () => session.leave();
  // ルームを離れたときに、参加者ごとの表示と共有中の状態を片付ける
  function resetRoom() {
    hooks.emit('multiplayer:leave');
    relay.clear();
    uploadQueue.length = 0;
    avatarUploads.clear();
    receiveAvatars = true;
    sharedLocks.reset();
    stateSync.reset();
    avatarGeneration++;
    localAvatar = null;
    approvedRoot = null;
    // Leaving a room releases model bytes, not the user's sharing choice.
    if (approvedChoice) avatarProgress(t('multiplayer.share.kept'));
    for (const id of offers.keys()) releaseAvatar(id);
    screens.closeAll();
    members.reset();
    for (const id of remotes.keys()) remove(id);
    panel.querySelector('[data-count]').textContent = t('multiplayer.count', { count: 0 });
  }
  function send(c, msg) {
    return session.send(c, msg);
  }
  // action が codec の上限を超えたときは、重要度の低い項目から省いて送る（位置と姿勢は必ず届ける）
  const OPTIONAL_ACTION_FIELDS = [
    ['face', {}],
    ['hands', null],
    ['hidden', []],
    ['cloth', []],
    ['look', [0, 0]],
    ['params', null]
  ];
  function encodeStateFallback(msg) {
    const action = compactAction(msg.action);
    let payload = encodeState({ ...msg, action });
    if (payload || !action) return payload;
    for (const [field, empty] of OPTIONAL_ACTION_FIELDS) {
      action[field] = empty;
      payload = encodeState({ ...msg, action });
      if (payload) return payload;
    }
    return encodeState({ ...msg, action: null });
  }
  function broadcast(msg, except) {
    session.broadcast(msg, except);
  }
  function valid(p) {
    return (
      Array.isArray(p) &&
      p.length === 4 &&
      p.every(Number.isFinite) &&
      Math.abs(p[0]) <= bounds.x &&
      p[1] >= bounds.yMin &&
      p[1] <= bounds.yMax &&
      Math.abs(p[2]) <= bounds.z &&
      Math.abs(p[3]) <= 10000
    );
  }
  function receive(id, p, pose, action) {
    if (!valid(p) || id === session.peer?.id) return;
    let r = remotes.get(id);
    if (!r) {
      if (remotes.size >= maxRemotes) return;
      const mesh = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.23, 0.95, 4, 8),
        new THREE.MeshLambertMaterial({ color: 0x60a5fa })
      );
      mesh.position.set(p[0], p[1] + 0.72, p[2]);
      scene.add(mesh);
      r = { mesh, target: new THREE.Vector3(), yaw: 0, footsteps: {} };
      remotes.set(id, r);
    }
    r.target.set(p[0], p[1] + 0.72, p[2]);
    r.action =
      action && typeof action === 'object'
        ? {
            id: typeof action.id === 'string' && isSharedEmote(action.id) ? action.id : null,
            t: Number.isFinite(action.t) ? Math.max(0, Math.min(10, action.t)) : 0,
            blend: Number.isFinite(action.blend) ? Math.max(0, Math.min(1, action.blend)) : 0,
            floor: action.floor === true,
            tuck: Number.isFinite(action.tuck) ? Math.max(0, Math.min(1, action.tuck)) : 0,
            blink: action.blink !== false,
            blinkClock: validateBlinkClock(action.blinkClock),
            expression: typeof action.expression === 'string' ? action.expression.slice(0, 64) : null,
            cloth: Array.isArray(action.cloth)
              ? action.cloth.slice(0, 32).map((i) => (Number.isInteger(i) && i >= 0 && i < 16 ? i : 0))
              : [],
            hidden: Array.isArray(action.hidden)
              ? action.hidden.slice(0, 64).filter((i) => Number.isInteger(i) && i >= 0 && i < 256)
              : [],
            look: [0, 1].map((i) =>
              Number.isFinite(action.look?.[i]) ? Math.max(-1.3, Math.min(1.3, action.look[i])) : 0
            ),
            face: Object.fromEntries(
              Object.entries(action.face && typeof action.face === 'object' ? action.face : {})
                .slice(0, 16)
                .filter(([k, v]) => k.length <= 32 && Number.isFinite(v))
                .map(([k, v]) => [k, Math.max(0, Math.min(1, v))])
            )
          }
        : null;
    if (r.action) r.action.params = cleanEmoteParams(action.params);
    if (r.action)
      r.action.hands = Object.fromEntries(
        ['left', 'right']
          .filter(
            (k) =>
              Array.isArray(action.hands?.[k]) && action.hands[k].length === 3 && action.hands[k].every(Number.isFinite)
          )
          .map((k) => [k, action.hands[k].map((v, i) => Math.max(i === 2 ? -0.5 : 0, Math.min(i === 2 ? 0.5 : 1, v)))])
      );
    if (r.action) r.action = hooks.applyFilters('multiplayer:receive-action', r.action, action, id);
    r.actionAt = performance.now();
    if (r.action && Number.isInteger(action.steps) && action.steps >= 0 && action.steps <= 0xffffffff) {
      r.action.steps = action.steps;
      const side = nextRemoteFootstep(r.footsteps, action.steps, r.actionAt);
      if (side !== null) {
        camera.updateWorldMatrix(true, false);
        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
        const spatial = spatialFootstep({ x: p[0], y: p[1], z: p[2] }, playerGroup.position, right);
        const run = Number.isFinite(pose?.[5]) ? Math.max(0, Math.min(1, pose[5])) : 0;
        playFootstep(run, side, spatial);
        hooks.emit('multiplayer:footstep', run, side, spatial);
      }
    }
    if (offers.has(id) && !avatarRefs.has(id) && !pending.has(id)) requestAvatar(id);
    r.yaw = p[3];
    if (Array.isArray(pose) && pose.length === 8 && pose.every(Number.isFinite))
      r.pose = pose.map((v, i) => (i === 7 ? Math.max(-10000, Math.min(10000, v)) : Math.max(0, Math.min(1, v))));
  }
  let stateSequence = 0;
  // 接続ごとの受信の状態（状態の通し番号と、ホストが受け付けた時刻）
  const linkState = new WeakMap();
  function onLinkOpen(c) {
    stateGate.reset();
    linkState.set(c, { last: 0, sequences: createSequenceFilter() });
    if (session.isHost) {
      for (const [id, o] of offers) if (id !== c.peer) send(c, { type: 'avatar-offer', id, ...o });
      stateSync.initial(c);
      sharedLocks.initial(c);
    }
    stateSync.snapshot();
    sendProfile();
    // 後から参加した人にも、ほかの参加者の表示名を知らせる
    relay.introduce(c);
    announceAvatar();
  }
  // 出来事（効果音など）。ホストは送り主を付けてほかの参加者に中継する。1つの接続から送れるのは1秒に30件まで
  const EVENT_LIMIT = 30;
  const eventCounts = new WeakMap();
  hooks.on('multiplayer:send', (name, data = null) => {
    if (!isConnected() || typeof name !== 'string') return;
    const msg = { type: 'event', name, data };
    if (!validEvent(msg)) return;
    broadcast(session.isHost ? { ...msg, id: session.peer?.id } : msg);
  });
  function validEvent(m) {
    if (typeof m.name !== 'string' || !/^[\w.:-]{1,64}$/.test(m.name)) return false;
    try {
      return JSON.stringify(m.data ?? null).length <= 512;
    } catch {
      return false;
    }
  }
  function receiveEvent(c, m) {
    if (!validEvent(m)) return;
    const now = performance.now();
    const count = eventCounts.get(c);
    if (!count || now - count.since > 1000) eventCounts.set(c, { since: now, n: 1 });
    else if (++count.n > EVENT_LIMIT) return;
    const sender = session.isHost ? c.peer : m.id;
    if (typeof sender !== 'string' || !members.has(sender)) return;
    if (session.isHost) broadcast({ type: 'event', name: m.name, data: m.data, id: sender }, c.peer);
    hooks.emit('multiplayer:event', m.name, m.data, { id: sender, spatial: spatialFor });
  }
  function spatialFor(position) {
    if (!position || ![position.x, position.y, position.z].every(Number.isFinite)) return { gain: 1, pan: 0 };
    camera.updateWorldMatrix(true, false);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    return spatialFootstep(position, playerGroup.position, right);
  }
  function onLinkMessage(c, m) {
    if (sharedLocks.receive(c, m) || stateSync.receive(m, c.peer, c)) return;
    if (m.type?.startsWith?.('avatar-')) {
      handleAvatar(c, m).catch((error) => console.warn('Avatar transfer failed', error));
      return;
    }
    if (relay.receive(c, m)) return;
    if (m.type === 'display') return;
    if (m.type === 'event') {
      receiveEvent(c, m);
      return;
    }
    const link = linkState.get(c);
    if (!link) return;
    if (m.type === 'state') {
      const sender = session.isHost ? c.peer : m.id;
      if (
        typeof sender !== 'string' ||
        (!session.isHost && !members.has(sender)) ||
        !link.sequences.accept(sender, m.seq)
      )
        return;
      const now = performance.now();
      if (session.isHost && now - link.last < 30) return;
      link.last = now;
      if (session.isHost) {
        if (!valid(m.p) || !members.has(c.peer)) return;
        receive(c.peer, m.p, m.pose, m.action);
        broadcast(
          {
            type: 'state',
            seq: m.seq,
            id: c.peer,
            p: m.p,
            pose: remotes.get(c.peer)?.pose,
            action: remotes.get(c.peer)?.action
          },
          c.peer
        );
      } else if (typeof m.id === 'string' && members.has(m.id)) receive(m.id, m.p, m.pose, m.action);
    } else if (!session.isHost && m.type === 'leave' && typeof m.id === 'string') {
      link.sequences.forget(m.id);
      remove(m.id);
    }
  }
  // 参加者の姿と表示名は、続いて届く参加者の一覧の退出（members の onLeave）で片付ける。
  // 先に消すと、退出の知らせに表示名を出せない
  function onLinkClose(c) {
    sharedLocks.drop(c.peer);
    if (!session.isHost) {
      sharedLocks.reset();
      stateSync.reset();
    }
  }
  const start = (asHost) => session.start(asHost, normalizeRoomCode(input.value));
  panel.querySelector('[data-host]').onclick = () => start(true);
  panel.querySelector('[data-join]').onclick = () => start(false);
  panel.querySelector('[data-leave]').onclick = leave;
  // 招待リンクから開いたときは、パネルを開いてそのまま参加する
  const invited = parseInviteHash(location.hash);
  if (invited) {
    history.replaceState(null, '', location.pathname + location.search);
    input.value = invited;
    if (openPanel()) void start(false);
  }
  // タブが裏にある間は描画のループが止まるため、一定間隔で同期だけを続ける（止まると相手からは固まって見える）
  let backgroundTimer = null;
  let backgroundTick = 0;
  document.addEventListener('visibilitychange', () => {
    clearInterval(backgroundTimer);
    backgroundTimer = null;
    if (!document.hidden) return;
    backgroundTick = performance.now();
    backgroundTimer = setInterval(() => {
      const now = performance.now();
      const dt = Math.min(1, (now - backgroundTick) / 1000);
      backgroundTick = now;
      try {
        updateMultiplayer(dt);
      } catch (error) {
        console.warn('Background multiplayer update failed', error);
      }
    }, 250);
  });
  function updateMultiplayer(dt) {
    registerSharedStates();
    try {
      sharedLocks.tick();
      stateSync.tick();
    } catch (error) {
      console.warn('Shared state update failed', error);
    }
    if (observedRoot !== avatar.root) {
      for (const [id, ref] of avatarRefs) {
        if (ref.localSource) {
          ref.release();
          avatarRefs.delete(id);
          const r = remotes.get(id);
          if (r) r.mesh.visible = true;
        }
      }
      observedRoot = avatar.root;
      preferenceRevision++;
      restoreChecked = false;
      approvedChoice = null;
      avatarGeneration++;
      localAvatar = null;
      approvedRoot = null;
      panel.querySelector('[data-avatar]').value = 'local';
      announceAvatar();
      if (session.peer?.open) avatarProgress(t('multiplayer.share.recheck'));
    }
    if (!restoreChecked && observedRoot && avatar.hasSource(observedRoot)) {
      restoreChecked = true;
      void restoreSharingChoice(observedRoot);
    }
    ensureSharePayload();
    for (const r of remotes.values()) {
      r.mesh.position.lerp(r.target, 1 - Math.exp(-12 * dt));
      r.mesh.rotation.y +=
        Math.atan2(Math.sin(r.yaw - r.mesh.rotation.y), Math.cos(r.yaw - r.mesh.rotation.y)) * (1 - Math.exp(-12 * dt));
      if (r.pose) {
        if (!r.renderPose) r.renderPose = r.pose.slice();
        for (let i = 0; i < 7; i++) r.renderPose[i] = THREE.MathUtils.damp(r.renderPose[i], r.pose[i], 15, dt);
        const phase = r.pose[7],
          delta = Math.atan2(Math.sin(phase - r.renderPose[7]), Math.cos(phase - r.renderPose[7]));
        r.renderPose[7] += delta * (1 - Math.exp(-20 * dt));
        const [sit, crouch, deep, prone] = r.renderPose;
        r.mesh.scale.y = 1 - Math.max(sit * 0.45, crouch * 0.25, deep * 0.5, prone * 0.75);
        r.mesh.rotation.x = (prone * Math.PI) / 2;
      }
    }
    // プラグインは参加者の一覧を見て、アバターの姿勢に重ねる項目（overrides）を決める（持ち運んでいる物など）
    const listed = [];
    for (const [id, r] of remotes) {
      r.overrides = {};
      listed.push({
        id,
        position: { x: r.mesh.position.x, y: r.mesh.position.y - 0.72, z: r.mesh.position.z },
        heading: r.mesh.rotation.y,
        action: r.action,
        actionAt: r.actionAt,
        overrides: r.overrides
      });
    }
    hooks.emit('multiplayer:remotes', listed, dt);
    // ほかのエリアにいる参加者などを隠す（multiplayer:remote-visible が false を返した参加者）
    const shown = new Set();
    for (const remote of listed) {
      const visible = hooks.check('multiplayer:remote-visible', remote);
      if (visible) shown.add(remote.id);
      const r = remotes.get(remote.id);
      r.mesh.visible = visible && !avatarRefs.has(remote.id);
    }
    const updatedMaterials = new Set();
    lod.begin();
    for (const [id, ref] of avatarRefs) {
      const r = remotes.get(id);
      if (!r) continue;
      const a = { ...r.action, ...r.overrides },
        actor = ref.actor || ref.root;
      actor.visible = shown.has(id);
      const clothKey = (a.cloth || []).join(',');
      if (ref.clothTargets?.size && ref.clothKey !== clothKey) {
        ref.clothKey = clothKey;
        applyClothVariants(ref, a.cloth || []);
      }
      const hiddenKey = (a.hidden || []).join(',');
      if (ref.partNodes?.size && ref.hiddenParts !== hiddenKey) {
        ref.hiddenParts = hiddenKey;
        const hidden = new Set(a.hidden);
        for (const [index, node] of ref.partNodes) node.visible = !hidden.has(index);
      }
      actor.position.copy(r.mesh.position);
      actor.position.y -= 0.72;
      actor.rotation.y = r.mesh.rotation.y;
      try {
        // 遠くにいる・画面の外にいる参加者は、姿勢の更新を間引く
        const step = lod.due(ref, dt, {
          position: actor.position,
          height: ref.height ?? avatar.height,
          visible: actor.visible
        });
        if (step > 0)
          ref.controller.update(step, {
            pose: r.renderPose,
            action: a,
            actionAge: Math.max(0, (performance.now() - (r.actionAt || performance.now())) / 1000)
          });
        if (!ref.localSource)
          for (const material of ref.animatedMaterials || []) {
            if (!updatedMaterials.has(material)) {
              material.update(dt);
              updatedMaterials.add(material);
            }
          }
      } catch (error) {
        console.warn('Remote avatar update failed', error);
        releaseAvatar(id);
        r.mesh.visible = true;
      }
    }
    offerElapsed += dt;
    if (offerElapsed > 5) {
      offerElapsed = 0;
      if (session.peer?.open) announceAvatar();
    }
    elapsed += dt;
    if (elapsed < 0.066) return;
    elapsed = 0;
    if (!session.peer?.open) return;
    const { x, y, z } = playerGroup.position;
    const local = localState();
    const pose = (local.pose ?? []).slice(0, 7).map((v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0));
    while (pose.length < 7) pose.push(0);
    pose.push(Number.isFinite(local.pose?.[7]) ? local.pose[7] % (2 * Math.PI) : 0);
    const action = local.action ?? {};
    const state = {
      type: 'state',
      seq: (stateSequence = (stateSequence + 1) >>> 0),
      id: session.peer.id,
      p: [x, y, z, playerGroup.rotation.y],
      pose,
      action: hooks.applyFilters('multiplayer:action', {
        ...action,
        params: cleanEmoteParams(action.params),
        blinkClock: action.blinkClock ?? getLocalBlinkClock(),
        hidden: avatar.hiddenParts().slice(0, 64),
        cloth: avatar.clothVariantIndices().slice(0, 32),
        look: (action.look ?? []).map((v) => Math.round(v * 1000) / 1000),
        face: Object.fromEntries(
          Object.entries(action.face ?? {})
            .slice(0, 16)
            .map(([k, v]) => [k, Math.round(v * 100) / 100])
        )
      })
    };
    if (stateGate.shouldSend(state, performance.now() / 1000)) broadcast(state);
  }

  // Names plus occurrence index preserve duplicate bone names in a model.
  function announceAvatar() {
    broadcast({
      type: 'avatar-offer',
      id: session.peer?.id,
      hash: localAvatar?.hash || null,
      mode: localAvatar?.mode || 'local',
      source: localAvatar?.source || null
    });
  }
  function getStoredSharingChoice() {
    try {
      return readSharePreference(window.localStorage, SHARE_PREFERENCE_KEY);
    } catch {
      return null;
    }
  }
  function storeSharingChoice(value) {
    try {
      writeSharePreference(window.localStorage, value, SHARE_PREFERENCE_KEY);
    } catch {}
  }
  function clearSharingChoice() {
    preferenceRevision++;
    restoreChecked = true;
    approvedChoice = null;
    approvedRoot = null;
    avatarGeneration++;
    localAvatar = null;
    storeSharingChoice(null);
    announceAvatar();
  }
  async function restoreSharingChoice(root) {
    const saved = getStoredSharingChoice();
    if (!saved) return;
    const revision = preferenceRevision;
    try {
      const source = await avatar.sourceIdentity(root);
      if (revision !== preferenceRevision || root !== avatar.root) return;
      const choice = matchSharePreference(saved, source);
      if (!choice) {
        storeSharingChoice(null);
        avatarProgress(t('multiplayer.share.otherAvatar'));
        return;
      }
      approvedChoice = { ...choice, root };
      panel.querySelector('[data-avatar]').value = choice.mode;
      panel.querySelector('[data-quality]').value = choice.quality;
      avatarProgress(t('multiplayer.share.restored'));
      ensureSharePayload();
    } catch (error) {
      console.warn('Avatar sharing preference restoration failed', error);
    }
  }
  function ensureSharePayload() {
    const choice = approvedChoice;
    if (
      !choice ||
      choice.root !== avatar.root ||
      localAvatar ||
      encodingAvatar ||
      encodingAttempt === avatarGeneration ||
      !session.peer?.open ||
      ![...links.values()].some((c) => c.open)
    )
      return;
    const gen = avatarGeneration,
      root = choice.root;
    encodingAttempt = gen;
    encodingAvatar = true;
    approvedRoot = root;
    const valid = () => gen === avatarGeneration && root === avatar.root && approvedChoice === choice;
    void (async () => {
      try {
        const source = await avatar.sourceIdentity(root);
        if (!valid()) return;
        if (choice.source && source !== choice.source) {
          clearSharingChoice();
          panel.querySelector('[data-avatar]').value = 'local';
          avatarProgress(t('multiplayer.share.appearanceChanged'));
          return;
        }
        const a = await encodeAvatar(root, choice.quality, (size) => {
          if (!valid()) throw Error(t('multiplayer.cancelled'));
          avatarProgress(
            t('multiplayer.convert.progress', {
              size: Number.isFinite(size) ? size + 'px' : t('multiplayer.quality.original')
            })
          );
        });
        if (!valid()) return;
        localAvatar = { ...a, mode: choice.mode, source };
        announceAvatar();
        avatarProgress(t('multiplayer.share.model', { size: (a.bytes.byteLength / 1048576).toFixed(1) }));
      } catch (error) {
        if (valid()) {
          console.error('Avatar export failed', error);
          approvedRoot = null;
          avatarProgress(t('multiplayer.convert.failed', { error: String(error?.message || error).slice(0, 180) }));
        }
      } finally {
        encodingAvatar = false;
      }
    })();
  }
  panel.querySelector('[data-apply]').onclick = async () => {
    receiveAvatars = true;
    failedAvatars.clear();
    const mode = panel.querySelector('[data-avatar]').value;
    const quality = panel.querySelector('[data-quality]').value;
    const root = avatar.root;
    observedRoot = root;
    clearSharingChoice();
    const revision = preferenceRevision;
    if (mode === 'local') {
      avatarProgress(t('multiplayer.share.savedLocal'));
      return;
    }
    if (!root || !confirm(t('multiplayer.share.confirm'))) {
      panel.querySelector('[data-avatar]').value = 'local';
      return;
    }
    try {
      const source = await avatar.sourceIdentity(root);
      if (revision !== preferenceRevision || root !== avatar.root) return;
      approvedChoice = { root, source, mode, quality };
      if (source) storeSharingChoice({ source, mode, quality });
      avatarProgress(t('multiplayer.share.saved'));
      ensureSharePayload();
    } catch (error) {
      if (revision === preferenceRevision) {
        panel.querySelector('[data-avatar]').value = 'local';
        avatarProgress(t('multiplayer.share.failed', { error: String(error?.message || error).slice(0, 120) }));
      }
    }
  };
  function routeAvatar(m, except) {
    if (session.isHost) {
      if (m.to) send(links.get(m.to) || {}, m);
      else broadcast(m, except);
    } else broadcast(m);
  }
  panel.querySelector('[data-avatar-cancel]').onclick = () => {
    receiveAvatars = false;
    uploadQueue.length = 0;
    avatarUploads.clear();
    clearSharingChoice();
    panel.querySelector('[data-avatar]').value = 'local';
    for (const id of [...offers.keys()]) {
      releaseAvatar(id);
      const r = remotes.get(id);
      if (r) r.mesh.visible = true;
    }
    avatarProgress(t('multiplayer.share.stopped'));
  };
  async function requestAvatar(id) {
    if (
      !receiveAvatars ||
      pending.has(id) ||
      (LOW_MEMORY_AVATAR_DEVICE && (pending.size > 0 || decodingAvatars.size > 0))
    )
      return;
    const o = offers.get(id);
    if (!o?.hash || !remotes.has(id) || failedAvatars.get(id) === o.hash) return;
    pending.set(id, o.hash);
    setTimeout(() => {
      if (
        pending.get(id) === o.hash &&
        !avatarRefs.has(id) &&
        !receiver.has(id + ':' + o.hash) &&
        !decodingAvatars.has(id)
      ) {
        pending.delete(id);
        if (session.peer?.open) routeAvatar({ type: 'avatar-cancel', id: session.peer.id, to: id, hash: o.hash });
      }
    }, 180000);
    const root = avatar.root;
    let source = null;
    try {
      source = await avatar.sourceIdentity(root);
    } catch (error) {
      console.warn('Avatar identity failed', error);
    }
    if (pending.get(id) !== o.hash || offers.get(id) !== o) return;
    if (
      root &&
      root === avatar.root &&
      ((o.source && source === o.source) || (localAvatar && localAvatar.hash === o.hash))
    ) {
      try {
        attachAvatarRef(id, o.hash, borrowLocalAvatar(root));
        avatarProgress(t('multiplayer.share.reused'));
        return;
      } catch (error) {
        console.warn('Local avatar reuse failed', error);
      }
    }
    if (pool.entries.has(o.hash)) {
      installAvatar(id, o.hash).catch(() => {
        pending.delete(id);
      });
      return;
    }
    routeAvatar({
      type: 'avatar-request',
      id: session.peer.id,
      to: id,
      hash: o.hash,
      compact: LOW_MEMORY_AVATAR_DEVICE
    });
  }
  async function installAvatar(id, hash, bytes, poolHash = hash) {
    const ref = await pool.acquire(poolHash, bytes);
    try {
      attachAvatarRef(id, hash, ref);
    } catch (error) {
      ref.release();
      throw error;
    }
  }
  // 受け取ったアバターを整えて、参加者の表示に使う（整える処理は @metaroom/avatar の prepareRemoteAvatar）
  function attachAvatarRef(id, hash, ref) {
    const r = remotes.get(id);
    if (!r || offers.get(id)?.hash !== hash || pending.get(id) !== hash) {
      ref.release();
      return;
    }
    prepareRemoteAvatar(ref, { createController });
    setAvatarBounds(ref);
    avatarRefs.get(id)?.release();
    avatarRefs.set(id, ref);
    r.mesh.visible = false;
    scene.add(ref.actor || ref.root);
    pending.delete(id);
  }

  async function handleAvatar(c, m) {
    if (session.isHost) m = { ...m, id: c.peer };
    if (typeof m.id !== 'string' || m.id.length > 80 || m.id === session.peer?.id) return;
    if (m.type === 'avatar-offer') {
      if (!members.has(m.id)) return;
      if (m.hash !== null && (!/^[a-f0-9]{64}$/.test(m.hash) || !['public', 'private'].includes(m.mode))) return;
      if (session.isHost) broadcast(m, c.peer);
      // 共有していない相手の知らせ（hash: null）は、記録がない状態と同じに扱う
      const known = offers.get(m.id);
      if ((known?.hash ?? null) === m.hash && (!m.hash || known.mode === m.mode)) {
        if (m.hash && !avatarRefs.has(m.id) && !pending.has(m.id)) requestAvatar(m.id);
        return;
      }
      releaseIncomingAvatar(m.id);
      const r = remotes.get(m.id);
      if (r) r.mesh.visible = true;
      if (m.hash) {
        offers.set(m.id, {
          hash: m.hash,
          mode: m.mode,
          source: typeof m.source === 'string' && m.source.length <= 12000 ? m.source : null
        });
        requestAvatar(m.id);
      }
      return;
    }
    if (typeof m.to !== 'string' || !members.has(m.id)) return;
    if (m.to !== session.peer?.id) {
      if (session.isHost && links.has(m.to)) send(links.get(m.to), m);
      return;
    }
    if (m.type === 'avatar-chunk-ack') {
      const job = avatarUploads.get(m.id);
      if (job?.hash === m.hash) acknowledge(job, m.offset, MAX_AVATAR_BYTES + 16);
      return;
    }
    if (m.type === 'avatar-cancel') {
      cancelUpload(m.id, m.hash);
      return;
    }
    if (m.type === 'avatar-request' && localAvatar?.hash === m.hash) {
      if (avatarUploads.has(m.id) || uploadQueue.some((j) => j.id === m.id)) return;
      if (avatarUploads.size >= MAX_UPLOADS) {
        uploadQueue.push({ id: m.id, hash: m.hash, compact: m.compact === true });
        routeAvatar({ type: 'avatar-wait', id: session.peer.id, to: m.id, hash: m.hash });
        return;
      }
      try {
        await startUpload(m.id, m.hash, m.compact === true);
      } catch (error) {
        avatarProgress(t('multiplayer.send.failed', { error: String(error?.message || error) }));
        routeAvatar({ type: 'avatar-failed', id: session.peer.id, to: m.id, hash: m.hash });
      }
      return;
    }
    if (m.type === 'avatar-ack' && localAvatar?.hash === m.hash) {
      avatarProgress(m.ok ? t('multiplayer.peer.loaded') : t('multiplayer.peer.loadFailed'));
      return;
    }
    if (pending.get(m.id) !== m.hash) return;
    if (m.type === 'avatar-failed') {
      failedAvatars.set(m.id, m.hash);
      pending.delete(m.id);
      clearTransfers(m.id);
      avatarProgress(t('multiplayer.peer.sendFailed'));
      return;
    }
    if (m.type === 'avatar-wait') {
      avatarProgress(t('multiplayer.peer.wait'));
      return;
    }
    const k = transferKey(m);
    if (m.type === 'avatar-begin') {
      if (
        !receiveAvatars ||
        !Number.isInteger(m.size) ||
        m.size < 20 ||
        m.size > MAX_AVATAR_BYTES + 16 ||
        receiver.has(k)
      )
        return;
      if (!/^[a-f0-9]{64}$/.test(m.payloadHash || '') || m.size > MAX_RECEIVING_BYTES) {
        pending.delete(m.id);
        routeAvatar({ type: 'avatar-cancel', id: session.peer.id, to: m.id, hash: m.hash });
        avatarProgress(t('multiplayer.receive.tooLarge'));
        return;
      }
      const meta = { id: m.id, payloadHash: m.payloadHash, iv: m.iv, key: m.key, lastProgress: 0 };
      if (receiver.begin(k, m.size, meta) === 'full') {
        pending.delete(m.id);
        failedAvatars.set(m.id, m.hash);
        routeAvatar({ type: 'avatar-cancel', id: session.peer.id, to: m.id, hash: m.hash });
        avatarProgress(t('multiplayer.receive.full'));
      }
      return;
    }
    if (m.type === 'avatar-chunk') {
      const received = receiver.chunk(k, m.offset, m.bytes);
      if (!received) return;
      const transfer = received.transfer;
      if (received.ack)
        routeAvatar({ type: 'avatar-chunk-ack', id: session.peer.id, to: m.id, hash: m.hash, offset: transfer.offset });
      const now = performance.now();
      if (now - transfer.lastProgress > 250 || transfer.offset === transfer.bytes.length) {
        transfer.lastProgress = now;
        avatarProgress(
          t('multiplayer.receive.progress', {
            percent: Math.floor((transfer.offset / transfer.bytes.length) * 100),
            done: (transfer.offset / 1048576).toFixed(1),
            total: (transfer.bytes.length / 1048576).toFixed(1)
          })
        );
      }
      if (!received.done) return;
      const o = offers.get(m.id);
      if (!o) return;
      decodingAvatars.set(m.id, transfer);
      try {
        const bytes =
          o.mode === 'private'
            ? await decryptAvatar({ bytes: transfer.bytes.buffer, iv: transfer.iv, key: transfer.key })
            : transfer.bytes.buffer;
        transfer.bytes = null;
        await installAvatar(m.id, m.hash, bytes, transfer.payloadHash);
        avatarProgress(
          t('multiplayer.receive.done', {
            used: Math.round(pool.estimatedBytes / 1048576),
            budget: Math.round(AVATAR_MEMORY_BUDGET / 1048576)
          })
        );
        routeAvatar({ type: 'avatar-ack', id: session.peer.id, to: m.id, hash: m.hash, ok: avatarRefs.has(m.id) });
      } catch (error) {
        routeAvatar({ type: 'avatar-ack', id: session.peer.id, to: m.id, hash: m.hash, ok: false });
        if (offers.get(m.id) === o) {
          pending.delete(m.id);
          failedAvatars.set(m.id, m.hash);
          avatarProgress(t('multiplayer.receive.failed', { error: String(error?.message || error).slice(0, 120) }));
        }
      } finally {
        if (decodingAvatars.get(m.id) === transfer) decodingAvatars.delete(m.id);
      }
    }
  }

  // 共有状態を今すぐ送り、key の変更がホストに受け付けられるまで待つ
  async function flushSharedState(key) {
    stateSync.tick();
    return stateSync.settled(key);
  }

  function cleanEmoteParams(p) {
    if (!p || typeof p !== 'object') return null;
    const vec = (v, n, max) =>
      Array.isArray(v) && v.length === n && v.every(Number.isFinite)
        ? v.map((x) => Math.round(Math.max(-max, Math.min(max, x)) * 1000) / 1000)
        : undefined;
    return {
      low: Number.isFinite(p.low) ? Math.max(0, Math.min(1, p.low)) : undefined,
      target: vec(p.target, 3, 12),
      position: vec(p.position, 3, 32),
      facing: vec(p.facing, 2, Math.PI)
    };
  }

  return {
    update: updateMultiplayer,
    locks: sharedLocks,
    flush: flushSharedState,
    isConnected,
    isSeatOccupied,
    memberLabel,
    members: () => [...members],
    shareScreen,
    openPanel,
    isPanelOpen: () => panel.open,
    leave
  };
}
