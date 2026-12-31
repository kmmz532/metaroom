// マルチプレイ。@metaroom/p2p で部屋をつなぎ、次のものを参加者と共有する。
//   - 参加者の位置・向き・姿勢・動作（変化がある間は毎秒15回、ない間は毎秒2回。ホストが中継する）。
//     遠隔の身体は AvatarEntity（participantId で識別。共有Entityには登録しない）
//   - アバター（@metaroom/avatar で GLB に変換し、分割して送る。Private は暗号化する。共有の設定は保存する）
//   - context.entities に置いた物（entityTransport を通信路として渡す）
//   - 表示名とチャット（chat プラグインの createChatRelay）・画面共有
//
// options
//   host: プラグインのホスト / t(key, params): 翻訳
//   scene・camera・player: three.js のシーン・カメラ・プレイヤーのオブジェクト
//   avatar: createAvatarLoader の戻り値（root・height・modelId・defaultAvatars・hasSource・sourceIdentity・annotateShared・partTargets・
//           clothVariantTargets・clothVariantIndices・hiddenParts）
//   localState(): 自分の { pose, action }。pose は [着席, しゃがみ, 深いしゃがみ, 伏せ, 歩行, 走行, 全力, 歩行の位相]、
//                 action は { steps, id, params, t, blend, floor, tuck, blink, blinkClock, expression, look, hands, face }
//   isSharedEmote(id): 共有してよいエモートか / createController(ref): 参加者のアバターの AvatarController を作る
//   playFootstep(run, side, spatial): 参加者の足音を鳴らす（省略可。フック multiplayer:footstep でも知らせる）
//   chat: { show({ name, text, kind }), bubble(id, text, head), setName(id, name, head), removeBubble(id) }
//   ui: { isOpen(), open(), close() } パネルを開いている間の扱い / toolbar: パネルを開くボタンの置き先（frame か要素）
//   idPrefix: PeerJS の ID の接頭辞 / protocol: 通信形式の版（既定は state-codec の PROTOCOL_VERSION）
//   nameStorageKey・sharePreferenceKey: 表示名・アバターの共有設定の保存先
//   maxRemotes: 自分を除く参加者の上限 / bounds: 受け付ける位置の範囲 { x, yMin, yMax, z }（既定と上限は ±2048 m）
//
// フック
//   multiplayer:action（書き換え）: 送る自分の動作。プラグインが項目を足す（持ち運んでいる物など）
//   multiplayer:send-action（書き換え）: 自分と、ホストが動かす人物の、送る直前の動作（clean, raw, id）。検証で落ちる値を項目として足す
//   multiplayer:receive-action（書き換え）: 届いた動作の検証済みの値（clean, raw, id）。足した項目を検証して加える
//   multiplayer:locate（書き換え）: 参加者を表示する位置と向き（{ position, heading }, action）。動く物に乗る人を、その物に合わせる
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
import { getLocalBlinkClock } from '@metaroom/avatar/avatar-expression.js';
import { applyClothVariants } from '@metaroom/avatar/avatar-remote.js';
import { createSequenceFilter } from '@metaroom/p2p/links.js';
import { createMemberList } from '@metaroom/p2p/members.js';
import { inviteUrl as roomInviteUrl, normalizeRoomCode, parseInviteHash } from '@metaroom/p2p/room-code.js';
import { createScreenShare } from '@metaroom/p2p/screen-share.js';
import { createStarSession, peerJsTransport } from '@metaroom/p2p/session.js';
import * as THREE from 'three';
import { createAvatarLod } from '../../avatar/avatar-lod.js';
import {
  cleanState,
  DEFAULT_BOUNDS,
  isValidPosition,
  packAction,
  packPose
} from '../../multiplayer/remote-action.js';
import { shouldAutoHost } from '../../multiplayer/auto-host.js';
import { createHostedCharacters } from '../../multiplayer/hosted-characters.js';
import { spatialFootstep } from '../../avatar/footsteps.js';
import { decodeState, encodeState, PROTOCOL_VERSION } from '../../multiplayer/state-codec.js';
import { compactAction, createStateGate } from '../../multiplayer/state-gate.js';
import { AvatarEntity, roomAvatarCollision } from '../../player/avatar-entity.js';
import { createCharacter } from '../../player/character.js';
import { createChatRelay } from '../chat/chat-relay.js';
import { carryValue } from '../../carry.js';
import { choicePref, loadPref, savePref } from '../../prefs.js';
import { eventProblem } from './event-message.js';
import { cleanText, loadName, MAX_NAME_LENGTH, saveName } from '../chat/chat-text.js';
import { createAvatarExchange } from './avatar-exchange.js';
import { createPanel } from './panel.js';
import { createBusyTrack, painted } from '../../ui/loading-panel.js';

const PLACEHOLDER_HEIGHT = 0.72; // 仮の姿（カプセル）の中心の高さ（m）

export function createMultiplayer({
  host,
  t,
  scene,
  camera,
  player: playerGroup,
  avatar,
  localState,
  isSharedEmote = () => false,
  createController,
  playFootstep = () => {},
  chat = {},
  ui = { isOpen: () => false, open() {}, close() {} },
  toolbar = null,
  idPrefix = 'metaroom-',
  protocol = PROTOCOL_VERSION,
  nameStorageKey = 'metaroom:player-name',
  sharePreferenceKey = 'metaroom:avatar-sharing:v1',
  maxRemotes = 7,
  independentNetwork = false,
  bounds = DEFAULT_BOUNDS
}) {
  const { hooks } = host;
  const showChatMessage = (message) => chat.show?.(message);
  const showChatBubble = (id, text, head) => chat.bubble?.(id, text, head);
  const removeChatBubble = (id) => chat.removeBubble?.(id);
  let elapsed = 0,
    offerElapsed = 0;
  const stateGate = createStateGate();
  const characters = createHostedCharacters();
  const lod = createAvatarLod(camera);
  // 接続の開始・切断・再接続とホストの中継は @metaroom/p2p の createStarSession が扱う。
  // 位置などの状態は混雑した接続へは送らない
  const session = createStarSession({
    // 通信機能の初回の起動は、1秒以上画面を止めることがある。接続中の表示を出してから始める
    transport: peerJsTransport({ load: () => painted().then(() => import('peerjs')) }),
    protocol,
    idPrefix,
    maxGuests: maxRemotes,
    decode: decodeState,
    encode: (msg) => (msg.type === 'state' ? encodeStateFallback(msg) : msg),
    droppable: (msg) => msg.type === 'state',
    events: {
      status: showSessionStatus,
      open: onLinkOpen,
      message: onLinkMessage,
      members: (ids) => updateMembers(ids),
      call: (c, p) => screens.receive(c, p),
      leave: resetRoom
    }
  });
  const links = session.links,
    remotes = new Map();
  let activeSession = null;
  let memberSnapshotKnown = false;
  // ほかの参加者が座っている椅子か（腰を下ろした参加者が、座面の近くにいるか）
  function isSeatOccupied(seat) {
    for (const { entity } of remotes.values()) {
      const sit = entity.pose()?.[0] ?? 0;
      const { x, z } = entity.actor.position;
      if (sit > 0.3 && Math.hypot(x - seat.x, z - (seat.wz ?? seat.z)) < 0.45)
        return true;
    }
    return false;
  }
  // 自分の画面だけで隠す参加者（アバター・名前・吹き出し・足音）と、音とチャットを止める参加者。部屋にいる間だけ保つ
  const hiddenMembers = new Set();
  const mutedMembers = new Set();
  function renderMembers() {
    const list = panel.querySelector('[data-members]');
    list.replaceChildren(
      ...[...members].map((id) => {
        const item = document.createElement('li');
        item.dataset.member = id;
        const name = Object.assign(document.createElement('span'), { textContent: memberLabel(id) });
        const toggle = (set, on, off) => {
          const button = Object.assign(document.createElement('button'), { type: 'button', className: 'btn' });
          button.textContent = t(set.has(id) ? off : on);
          button.setAttribute('aria-pressed', String(set.has(id)));
          button.addEventListener('click', () => {
            if (set.has(id)) set.delete(id);
            else set.add(id);
            renderMembers();
          });
          return button;
        };
        item.append(
          name,
          toggle(hiddenMembers, 'multiplayer.member.hide', 'multiplayer.member.show'),
          toggle(mutedMembers, 'multiplayer.member.mute', 'multiplayer.member.unmute')
        );
        return item;
      })
    );
  }
  // 参加者の一覧（自分を除く）は @metaroom/p2p の createMemberList が扱う
  const notifyMemberJoin = (id) => setTimeout(() => {
    if (!members.has(id)) return;
    const name = memberLabel(id);
    systemMessage(t('multiplayer.member.joined', { name }));
    hooks.emit('multiplayer:member-join', { id, name });
  }, 1500);
  const members = createMemberList({
    max: maxRemotes,
    onLeave: (id) => {
      const name = memberLabel(id);
      systemMessage(t('multiplayer.member.left', { name }));
      hooks.emit('multiplayer:member-leave', { id, name });
      screens.close(id);
      remove(id);
    },
    // 表示名は接続の直後に届くため、少し待ってから知らせる
    onJoin: notifyMemberJoin,
    onChange: () => {
      panel.querySelector('[data-count]').textContent = t('multiplayer.count', { count: members.size + 1 });
      for (const set of [hiddenMembers, mutedMembers]) for (const id of set) if (!members.has(id)) set.delete(id);
      renderMembers();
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
    const initial = !memberSnapshotKnown;
    members.update(ids, session.selfId);
    // 最初の一覧は参加者側では既存メンバーだが、ホスト側では今参加した人を含む。
    if (initial && session.isHost) for (const id of members) notifyMemberJoin(id);
    memberSnapshotKnown = true;
  }
  function shareScreen(stream) {
    screens.share(stream, [...members]);
  }
  // 部屋に入っていて、ほかの参加者とつながっているか
  function isConnected() {
    return !!session.selfId && session.anyOpen();
  }
  const panel = createPanel(t);
  document.body.append(panel);
  // アバターの共有（変換・送受信・共有の設定の保存）
  const avatars = createAvatarExchange({
    session,
    members,
    remotes,
    avatar,
    scene,
    panel,
    t,
    send,
    broadcast,
    createController,
    sharePreferenceKey
  });

  // ------------------------------------------
  // 表示名とチャット
  // ------------------------------------------
  const nameInput = panel.querySelector('[data-name]');
  const NAME_STORAGE_KEY = nameStorageKey;
  // 表示名は、ほかのワールドへ移るとき（world-link の carry）に引き継ぐ
  const carriedName = carryValue('player-name', () => loadName(localStorage, NAME_STORAGE_KEY) || undefined);
  if (cleanText(carriedName, MAX_NAME_LENGTH)) saveName(localStorage, carriedName, NAME_STORAGE_KEY);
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
  const remoteHead = (id) => (target) => {
    const r = remotes.get(id);
    if (!r) return null;
    const ref = avatars.refs.get(id);
    if (ref) {
      if (!(ref.actor || ref.root).visible) return null;
      if (ref.overhead) return ref.overhead(target);
      ref.root.getWorldPosition(target);
      target.y += ref.height;
      return target;
    }
    if (!r.mesh.visible) return null;
    // カプセルの上端。縮んだり横を向いたりしても、表示中のカプセル自身に追従する。
    const halfHeight = r.mesh.geometry.parameters.length / 2 + r.mesh.geometry.parameters.radius;
    return r.mesh.localToWorld(target.set(0, halfHeight, 0));
  };
  const selfHead = (target) => {
    if (!avatar.root?.visible) return null;
    if (avatar.overhead) return avatar.overhead(target);
    avatar.root.getWorldPosition(target);
    target.y += avatar.height;
    return target;
  };
  const setRemoteName = (id, name) => {
    const r = remotes.get(id);
    if (r && name) r.entity.name = name;
    chat.setName?.(id, name, remoteHead(id));
  };
  const setSelfName = () => chat.setName?.('self', myName(), selfHead);
  // 表示名とチャットの中継は chat プラグインの createChatRelay が扱う
  const relay = createChatRelay({
    room: {
      selfId: () => session.selfId,
      isHost: () => session.isHost,
      connected: () => links.size > 0,
      isMember: (id) => members.has(id),
      broadcast,
      send
    },
    myName,
    events: {
      name: (id, name) => {
        if (remotes.has(id)) setRemoteName(id, name);
        hooks.emit('multiplayer:names');
        renderMembers();
      },
      chat: (sender, chat) => {
        if (mutedMembers.has(sender)) return;
        // プラグインはフック chat:receive で発言を書き換えられる。null を返すと表示しない
        const shown = hooks.applyFilters('chat:receive', { name: memberLabel(sender), text: chat.text }, sender);
        if (!shown) return;
        appendChat(shown.name, shown.text);
        if (remotes.has(sender)) showChatBubble(sender, shown.text, remoteHead(sender));
      }
    }
  });
  const sendProfile = () => relay.sendProfile();
  setSelfName();
  nameInput.addEventListener('change', () => {
    saveName(localStorage, nameInput.value, NAME_STORAGE_KEY);
    nameInput.value = myName() || '';
    setSelfName();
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
  function openPanel() {
    if (ui.isOpen() || panel.open) return false;
    document.exitPointerLock?.();
    ui.open();
    panel.showModal();
    return true;
  }
  // toolbar に frame を渡すと addButton 経由になり、フック top-bar:buttons で
  // 消す・書き換えられる。要素を渡した場合は従来どおり直接置く
  let button;
  if (toolbar?.addButton) {
    button = toolbar.addButton({
      area: 'toolbar', id: 'btn-multiplayer', icon: 'users', label: t('multiplayer.button'),
      onClick: openPanel
    });
  } else {
    button = document.createElement('button');
    button.className = 'btn';
    button.innerHTML = '<i class="icon fa-solid fa-users" aria-hidden="true"></i><span></span>';
    button.querySelector('span').textContent = t('multiplayer.button');
    toolbar?.append(button);
    button.onclick = openPanel;
  }
  // 近くの参加者の設定（非表示・ミュート）を開く。パネルを開き、その参加者の行へ移る
  function openMember(id) {
    if (!openPanel()) return;
    const row = [...panel.querySelectorAll('[data-member]')].find((item) => item.dataset.member === id);
    row?.scrollIntoView({ block: 'center' });
    row?.querySelector('button')?.focus();
  }
  // 参加者の設定より、近くの物の操作を優先する
  host.registries.register('interactable', 'multiplayer-member', {
    stage: 'last',
    action: () =>
      [...remotes]
        .filter(([id, r]) => members.has(id) && (r.shown !== false || hiddenMembers.has(id)))
        .map(([id, r]) => ({
          target: r.mesh.position,
          reach: 1.2,
          approach: false,
          verb: t('multiplayer.member.settings'),
          name: memberLabel(id),
          opensUi: true,
          run: () => openMember(id)
        }))
  });
  panel.addEventListener('close', () => ui.close());
  panel.querySelector('[data-close]').onclick = () => panel.close();
  function refreshConnectionUi() {
    const active = session.isActive;
    for (const key of ['host', 'join']) panel.querySelector('[data-' + key + ']').disabled = active;
    panel.querySelector('[data-leave]').disabled = !active;
    const canInvite = session.isHost && session.selfId;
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
  const inviteUrl = () => {
    if (!session.isHost || !session.roomCode || typeof location === 'undefined') return null;
    return roomInviteUrl(location, session.roomCode);
  };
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
  function remove(id) {
    removeChatBubble(id);
    avatars.release(id);
    const r = remotes.get(id);
    remotes.delete(id);
    relay.forget(id);
    if (!r) return;
    scene.remove(r.mesh);
    r.mesh.geometry.dispose();
    r.mesh.material.dispose();
    r.entity.dispose();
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
    full: () => t('multiplayer.status.full'),
    idle: () => t('multiplayer.status.idle')
  };
  // 接続の結果を待っている間は、動く帯を出す
  const BUSY_STATUS = new Set(['preparing', 'joining', 'reconnecting']);
  const busyTrack = createBusyTrack();
  busyTrack.hidden = true;
  status.after(busyTrack);
  function showSessionStatus(kind, detail = {}) {
    busyTrack.hidden = !BUSY_STATUS.has(kind);
    say(SESSION_STATUS[kind]?.(detail) ?? kind);
    if (kind === 'hosting' && session.isHost && !activeSession) {
      const url = inviteUrl();
      if (url) {
        activeSession = { roomCode: session.roomCode, inviteUrl: url, startedAt: Date.now() };
        hooks.emit('multiplayer:session-open', { ...activeSession });
      }
    }
  }
  const leave = () => session.leave();
  // ルームを離れたときに、参加者ごとの表示と共有中の状態を片付ける
  function resetRoom() {
    if (activeSession) {
      const closedAt = Date.now();
      hooks.emit('multiplayer:session-close', {
        ...activeSession,
        closedAt,
        durationMs: Math.max(0, closedAt - activeSession.startedAt)
      });
      activeSession = null;
    }
    memberSnapshotKnown = false;
    hooks.emit('multiplayer:leave');
    relay.clear();
    avatars.reset();
    screens.closeAll();
    members.reset();
    hiddenMembers.clear();
    mutedMembers.clear();
    renderMembers();
    for (const id of remotes.keys()) remove(id);
    characters.drop();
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
  const positionLimit=Math.max(bounds.x,bounds.z,Math.abs(bounds.yMin),Math.abs(bounds.yMax));
  const valid = (p) => isValidPosition(p, bounds);
  // 届いた状態を検査する。参加者と、ホストが動かす人物に共通。受け付けられなければ null
  const cleanFrom = (id, message) =>
    cleanState(message, {
      bounds,
      isSharedEmote,
      positionLimit,
      extend: (action, raw) => hooks.applyFilters('multiplayer:receive-action', action, raw, id)
    });
  function receive(id, message) {
    if (id === session.selfId) return;
    const state = cleanFrom(id, message);
    if (!state) return;
    const { p } = state;
    let r = remotes.get(id);
    if (!r) {
      if (remotes.size >= maxRemotes) return;
      const mesh = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.23, 0.95, 4, 8),
        new THREE.MeshLambertMaterial({ color: 0x60a5fa })
      );
      mesh.position.set(p[0], p[1] + PLACEHOLDER_HEIGHT, p[2]);
      mesh.rotation.y = p[3];
      scene.add(mesh);
      const character = createCharacter({
        locate: ({ position, heading, action }) => hooks.applyFilters('multiplayer:locate', { position, heading }, action),
        onStep(run, side) {
          // 表示していない部屋にいる参加者の足音は鳴らさない
          if (added.shown === false || mutedMembers.has(id)) return;
          const spatial = spatialFor(character.actor.position);
          playFootstep(run, side, spatial);
          hooks.emit('multiplayer:footstep', run, side, spatial, hooks.applyFilters('floor:surface', null, character.actor.position));
        }
      });
      // 遠隔の身体も AvatarEntity。参加者IDで識別し、共有Entityには登録しない
      const entity = new AvatarEntity({
        name: relay.nameOf(id) || id, participantId: id, character,
        position: [p[0], p[1], p[2]], yaw: p[3]
      })._markAdded();
      // 身体の柔らかい当たり判定（既定）。部屋の avatarCollision で切れる。
      // 遠隔は相手の権威なので押されず、押し戻しの一部だけ受ける
      entity.registerBodyCollider(hooks, { roomCollision: roomAvatarCollision(host.registries) });
      r = { mesh, entity, character: entity.character, ready: !avatar.prepare };
      // 仮の姿も、シェーダーの準備が終わってから表示する
      const added = r;
      avatar
        .prepare?.(mesh)
        .catch((error) => console.warn('Placeholder preparation failed', error))
        .finally(() => (added.ready = true));
      remotes.set(id, r);
      setRemoteName(id, relay.nameOf(id));
    }
    r.entity.receive(state);
    // The first presentation after a packet must evaluate new time-based actions,
    // even when Avatar LOD would otherwise skip this frame.
    r.presentationDirty = true;
    hooks.emit('multiplayer:state-received', id);
    avatars.requestMissing(id);
  }
  let stateSequence = 0;
  // 接続ごとの受信の状態（状態の通し番号と、ホストが受け付けた時刻）
  const linkState = new WeakMap();
  function onLinkOpen(c) {
    stateGate.reset();
    characters.resend();
    linkState.set(c, { last: 0, sequences: createSequenceFilter() });
    if (session.isHost) avatars.introduce(c);
    sendProfile();
    // 後から参加した人にも、ほかの参加者の表示名を知らせる
    relay.introduce(c);
    avatars.announce();
  }
  // 出来事（効果音など）。ホストは送り主を付けてほかの参加者に中継する。1つの接続から送れるのは1秒に30件まで
  const EVENT_LIMIT = 30;
  const eventCounts = new WeakMap();
  // ほかの参加者の動きが飛び飛びに見えない頻度で描画する
  hooks.filter('render:rate', (rate) => (remotes.size ? Math.max(rate, 30) : rate));
  // 参加者を表示する距離（m）。0 は制限しない
  const REMOTE_DISTANCES = [0, 10, 20, 40];
  const distanceSetting = choicePref({
    hooks,
    name: 'remote-distance',
    choices: REMOTE_DISTANCES,
    share: 'remote-distance',
    label: () => t('multiplayer.settings.distance'),
    optionLabel: (d) => (d ? t('multiplayer.settings.distance.meters', { meters: d }) : t('multiplayer.settings.distance.all'))
  });
  hooks.on('multiplayer:send-to', (id, name, data = null) => {
    if (!isConnected() || !session.isHost || typeof id !== 'string' || !members.has(id)) return;
    const msg = { type: 'event', name, data, id: session.selfId };
    const link = links.get(id);
    if (link && sendable(msg)) send(link, msg);
  });
  hooks.on('multiplayer:send', (name, data = null) => {
    if (!isConnected() || typeof name !== 'string') return;
    const msg = { type: 'event', name, data };
    if (!sendable(msg)) return;
    broadcast(session.isHost ? { ...msg, id: session.selfId } : msg);
  });
  // 自分が送る出来事を検査し、送れない理由を開発者に知らせる
  function sendable(msg) {
    const problem = eventProblem(msg, session.isHost);
    if (problem) console.warn(`multiplayer:send ${msg.name}: ${problem}`);
    return !problem;
  }
  function receiveEvent(c, m) {
    if (eventProblem(m, !session.isHost)) return;
    const now = performance.now();
    const count = eventCounts.get(c);
    if (!count || now - count.since > 1000) eventCounts.set(c, { since: now, n: 1 });
    else if (++count.n > EVENT_LIMIT) return;
    const sender = session.isHost ? c.peer : m.id;
    if (typeof sender !== 'string' || !members.has(sender)) return;
    if (session.isHost) broadcast({ type: 'event', name: m.name, data: m.data, id: sender }, c.peer);
    hooks.emit('multiplayer:event', m.name, m.data, {
      id: sender,
      spatial: mutedMembers.has(sender) ? () => ({ gain: 0, pan: 0 }) : spatialFor
    });
  }
  // 共有する物（world/entity/）の通信。Host と各参加者の間だけで送り、中継しない
  const MAX_ENTITY_INPUT = 4096;
  let entityReceiver = null;
  function receiveEntities(c, m) {
    if (!entityReceiver) return;
    if (session.isHost) {
      if (!members.has(c.peer)) return;
      try {
        if (JSON.stringify(m.data).length > MAX_ENTITY_INPUT) return;
      } catch {
        return;
      }
    }
    entityReceiver(c.peer, m.data);
  }
  const entityTransport = {
    isConnected,
    isHost: () => session.isHost,
    selfId: () => session.selfId,
    selfName: myName,
    hostId: () => session.openIds()[0] ?? null,
    members: () => [...members],
    // to が null なら Host へ送る
    send(to, data) {
      const link = to === null ? session.links.values().next().value : links.get(to);
      if (link) send(link, { type: 'entities', data });
    },
    onReceive(receiver) { entityReceiver = receiver; }
  };
  function spatialFor(position) {
    if (!position || ![position.x, position.y, position.z].every(Number.isFinite)) return { gain: 1, pan: 0 };
    camera.updateWorldMatrix(true, false);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    return spatialFootstep(position, playerGroup.position, right);
  }
  function onLinkMessage(c, m) {
    if (m.type?.startsWith?.('avatar-')) {
      avatars.receive(c, m).catch((error) => console.warn('Avatar transfer failed', error));
      return;
    }
    if (relay.receive(c, m)) return;
    if (m.type === 'event') {
      receiveEvent(c, m);
      return;
    }
    if (m.type === 'entities') {
      receiveEntities(c, m);
      return;
    }
    const link = linkState.get(c);
    if (!link) return;
    if (m.type === 'state') {
      const sender = session.isHost ? c.peer : m.id;
      if (
        typeof sender !== 'string' ||
        // ホストが動かす人物の状態は、ホストからだけ受け付ける
        (session.isHost ? characters.has(sender) : !members.has(sender) && !characters.has(sender)) ||
        !link.sequences.accept(sender, m.seq)
      )
        return;
      const now = performance.now();
      if (session.isHost && now - link.last < 30) return;
      link.last = now;
      if (session.isHost) {
        if (!valid(m.p) || !members.has(c.peer)) return;
        receive(c.peer, m);
        broadcast(
          {
            type: 'state',
            seq: m.seq,
            time: m.time,
            id: c.peer,
            p: m.p,
            pose: remotes.get(c.peer)?.entity.received().pose,
            action: remotes.get(c.peer)?.entity.received().action
          },
          c.peer
        );
      } else if (characters.has(sender)) {
        const state = cleanFrom(sender, m);
        if (state) characters.receive(sender, state);
      } else receive(sender, m);
    } else if (!session.isHost && m.type === 'leave' && typeof m.id === 'string') {
      // 通し番号は残し、遅れて届いた前の状態で再び現れないようにする
      if (characters.has(m.id)) return characters.drop(m.id);
      link.sequences.forget(m.id);
      remove(m.id);
    }
  }
  const start = (asHost) => session.start(asHost, normalizeRoomCode(input.value));
  panel.querySelector('[data-host]').onclick = () => start(true);
  panel.querySelector('[data-join]').onclick = () => start(false);
  panel.querySelector('[data-leave]').onclick = leave;
  const autoHostInput = panel.querySelector('[data-auto-host]');
  autoHostInput.checked = loadPref('auto-host', false);
  autoHostInput.addEventListener('change', () => savePref('auto-host', autoHostInput.checked));
  // 招待の指定は下で URL から消すため、先に判定する
  const autoHost = shouldAutoHost(autoHostInput.checked, location);
  let closed = false;
  // 部屋が組み上がる前に、物の状態を受け取らないようにする。このプラグインより後に登録される部屋も待つ
  const startWhenBuilt = (asHost) => void Promise.resolve().then(() => host.built()).then(() => { if (!closed) return asHost ? session.start(true) : start(false); });
  // 招待リンクから開いたときは、パネルを開いてそのまま参加する
  const invited = parseInviteHash(location.hash);
  if (invited) {
    history.replaceState(null, '', location.pathname + location.search);
    input.value = invited;
    if (openPanel()) startWhenBuilt(false);
  }
  // 設定が有効なら、パネルを開かずにルームを作成する
  if (autoHost) startWhenBuilt(true);
  // タブが裏にある間は描画のループが止まるため、一定間隔で同期だけを続ける（止まると相手からは固まって見える）
  let backgroundTimer = null;
  let backgroundTick = 0;
  function onVisibilityChange() {
    clearInterval(backgroundTimer);
    backgroundTimer = null;
    if (independentNetwork || !document.hidden) return;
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
  }
  document.addEventListener('visibilitychange', onVisibilityChange);
  // 離れたページは「戻る」操作のために凍結して残ることがあり、接続だけが応答を続ける。相手から見えなくなる前に部屋を離れる
  addEventListener('pagehide', leave);
  function updateNetwork(dt, {woke=false,interrupted=false}={}) {
    avatars.update();
    sendLocalState(dt,woke||interrupted);
  }
  function updateMultiplayer(dt) {
    if (!independentNetwork) updateNetwork(dt);
    let interpolating = false;
    let presentationActive = false;
    for (const r of remotes.values()) {
      const { actor } = r.entity;
      interpolating = r.entity.follow(dt, true) || interpolating;
      r.mesh.position.copy(actor.position);
      r.mesh.position.y += PLACEHOLDER_HEIGHT;
      r.mesh.rotation.y = actor.rotation.y;
      const pose = r.entity.pose();
      if (!pose) continue;
      const [sit, crouch, deep, prone] = pose;
      r.mesh.scale.y = 1 - Math.max(sit * 0.45, crouch * 0.25, deep * 0.5, prone * 0.75);
      r.mesh.rotation.x = (prone * Math.PI) / 2;
    }
    // プラグインは参加者の一覧を見て、アバターの姿勢に重ねる項目（overrides）を決める（持ち運んでいる物など）
    const listed = [];
    for (const [id, r] of remotes) {
      r.overrides = {};
      const { actor } = r.entity;
      listed.push({
        ...describeRemote(id, {
          position: actor.position,
          heading: actor.rotation.y,
          pose: r.entity.pose(),
          action: r.entity.action(),
          at: performance.now() - r.entity.actionAge() * 1000
        }, r.entity),
        rightHand: avatars.refs.get(id)?.controller?.rig?.rightHand ?? null,
        overrides: r.overrides
      });
    }
    hooks.emit('multiplayer:remotes', listed, dt);
    // ほかの部屋にいる参加者などを隠す（multiplayer:remote-visible が false を返した参加者）
    const shown = new Set();
    for (const remote of listed) {
      const r0 = remotes.get(remote.id);
      const visible =
        !hiddenMembers.has(remote.id) &&
        (!distanceSetting.get() || r0.mesh.position.distanceToSquared(playerGroup.position) <= distanceSetting.get() ** 2) &&
        hooks.check('multiplayer:remote-visible', remote);
      if (visible) shown.add(remote.id);
      const r = remotes.get(remote.id);
      r.shown = visible;
      r.mesh.visible = r.ready && visible && !avatars.refs.has(remote.id);
    }
    const updatedMaterials = new Set();
    lod.begin();
    for (const [id, r] of remotes) if (!avatars.refs.has(id)) r.presentationActive = false;
    for (const [id, ref] of avatars.refs) {
      const r = remotes.get(id);
      if (!r) continue;
      const a = { ...r.entity.action(), ...r.overrides },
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
      r.entity.place(ref);
      avatars.setHeightScale(id, a.avatarScale ?? 1);
      try {
        // 遠くにいる・画面の外にいる参加者は、姿勢の更新を間引く
        const blinkActive = ref.controller?.isAutoBlinking?.(r.entity.actionAge()) === true;
        const step = lod.due(ref, dt, {
          position: actor.position,
          height: ref.height ?? avatar.height,
          visible: actor.visible,
          force: (r.presentationDirty || blinkActive) && actor.visible
        });
        if (step > 0) {
          if (actor.visible) r.presentationDirty = false;
          r.presentationActive = r.entity.render(ref, step, a);
        }
        if (!actor.visible) r.presentationActive = false;
        if (actor.visible && r.presentationActive) presentationActive = true;
        if (!ref.localSource)
          for (const material of ref.animatedMaterials || []) {
            if (!updatedMaterials.has(material)) {
              material.update(dt);
              updatedMaterials.add(material);
            }
          }
      } catch (error) {
        r.presentationActive = false;
        console.warn('Remote avatar update failed', error);
        // 同じアバターを受け取り直しても失敗するため、別のアバターが届くまで求めない
        avatars.reject(id);
      }
    }
    return interpolating || presentationActive;
  }
  function sendLocalState(dt, force=false) {
    offerElapsed += dt;
    if (offerElapsed > 5) {
      offerElapsed = 0;
      if (session.selfId) avatars.announce();
    }
    elapsed += dt;
    if (elapsed < 0.066&&!force) return;
    elapsed %= 0.066;
    if (!session.selfId) return;
    if(force){stateGate.reset();characters.resend();}
    if (session.isHost)
      characters.send({
        prepare: (id, { position, heading, pose, action }) => ({
          p: [position.x, position.y, position.z, heading],
          pose: packPose(pose),
          action: sentAction(id, action)
        }),
        state: (id, state) => broadcastState(id, state),
        leave: (id) => broadcast({ type: 'leave', id })
      });
    const { x, y, z } = playerGroup.position;
    const local = localState();
    const pose = packPose(local.pose);
    // The physical avatar stops moving while rendering is suspended. Do not
    // advertise frozen walking/running blends as ongoing locomotion.
    if(document.hidden)pose.fill(0,4,7);
    const action = local.action ?? {};
    const state = {
      p: [x, y, z, playerGroup.rotation.y],
      pose,
      action: sentAction(
        session.selfId,
        hooks.applyFilters('multiplayer:action', {
          ...action,
          blinkClock: action.blinkClock ?? getLocalBlinkClock(),
          hidden: avatar.hiddenParts().slice(0, 64),
          cloth: avatar.clothVariantIndices().slice(0, 32)
        })
      )
    };
    if (stateGate.shouldSend(state, performance.now() / 1000)) broadcastState(session.selfId, state);
  }
  const sentAction = (id, action) =>
    hooks.applyFilters('multiplayer:send-action', packAction(action, { positionLimit }), action, id);
  function broadcastState(id, state) {
    broadcast({ type: 'state', seq: (stateSequence = (stateSequence + 1) >>> 0), time: performance.now(), id, ...state });
  }

  // プラグインを外すときに、部屋を離れて画面の部品を片付ける
  function dispose() {
    closed = true;
    session.leave();
    removeChatBubble('self');
    clearInterval(backgroundTimer);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    removeEventListener('pagehide', leave);
    if (panel.open) {
      panel.close();
      ui.close();
    }
    panel.remove();
    button.remove();
  }

  function nextAutoBlinkIn() {
    let next = Infinity;
    for (const [id, ref] of avatars.refs) {
      const remote = remotes.get(id);
      if (!remote?.shown || !(ref.actor || ref.root).visible) continue;
      const delay = ref.controller?.nextAutoBlinkIn?.(remote.entity.actionAge());
      if (Number.isFinite(delay) && delay >= 0) next = Math.min(next, delay);
    }
    return next < Infinity ? next : null;
  }

  // Gameplay uses received positions, not camera-dependent interpolation.
  function remoteStates(){
    return Array.from(remotes,([id,r])=>describeRemote(id,r.entity.received()));
  }
  // 参加者の一覧の1件。state は、表示している状態か、最後に届いた状態
  function describeRemote(id, { position: { x, y, z }, heading, pose, action, at }, entity = null) {
    return {
      id,
      entity,
      avatarEntity: entity,
      position: { x, y, z },
      heading,
      prone: pose?.[3] ?? 0,
      seated: action?.floor ? pose?.[0] ?? 0 : 0,
      avatarHeight: avatars.refs.get(id)?.height ?? 1.6,
      action,
      actionAt: at
    };
  }
  // コード（招待コード）のルームへ参加する。自分だけのルームは閉じてから参加する。失敗の理由（code・busy）を返す
  function join(code) {
    const normalized = normalizeRoomCode(code);
    if (!normalized) return 'code';
    if (session.isActive && (!session.isHost || members.size)) return 'busy';
    session.leave();
    input.value = normalized;
    void session.start(false, normalized);
    return null;
  }
  return {
    update: updateMultiplayer,
    updateNetwork,
    entityTransport,
    remoteStates,
    nextAutoBlinkIn,
    isConnected,
    isHost: () => session.isHost,
    selfId: () => session.selfId,
    selfName: myName,
    inviteUrl,
    hostId: () => session.isHost ? session.selfId : session.openIds()[0] ?? null,
    isSeatOccupied,
    // ホストが動かす、参加者ではない人物を登録する（src/multiplayer/hosted-characters.js）
    hostCharacter: characters.register,
    memberLabel,
    members: () => [...members],
    shareScreen,
    openPanel,
    isPanelOpen: () => panel.open,
    leave,
    host: () => void session.start(true),
    join,
    dispose
  };
}
