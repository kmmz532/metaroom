// アバターの共有。自分のアバターを GLB に変換して参加者へ送り、参加者のアバターを受け取って表示に使う形に整える。
//   - 参加者は avatar-offer（ハッシュと公開の種類）で知らせ合い、持っていないアバターだけを avatar-request で求める
//   - 本体は分割して送る（avatar-begin・avatar-chunk・avatar-chunk-ack）。Private は暗号化する
//   - 標準アバターは全員が同じファイルを取得できるため、id（model）だけを知らせ、本体は送らない。共有の設定も不要とする
//     カスタマイズの設定（custom）も知らせ、設定だけが変わったときは、表示中のアバターに反映する
//   - 共有の選択は保存し、次に同じアバターを読み込んだときに戻す
//
// 戻り値の refs は、参加者の ID → 表示に使うアバター（@metaroom/avatar の AvatarPool の参照）
import { prepareRemoteAvatar } from '@metaroom/avatar/avatar-remote.js';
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
import { setAvatarBounds } from '../../avatar/avatar-lod.js';
import { createOverheadAnchor } from '../../avatar/overhead-anchor.js';
import { clampAvatarHeightScale } from '../../avatar/avatar-height.js';
import {
  matchSharePreference,
  readSharePreference,
  writeSharePreference
} from '../../multiplayer/avatar-share-preference.js';

export function createAvatarExchange({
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
}) {
  // アバターの表示の切り替えに使う情報（GLB に書き込み、受け取った側で読む）
  const avatarScene = {
    annotate: avatar.annotateShared,
    partTargets: avatar.partTargets,
    clothTargets: avatar.clothVariantTargets
  };
  const encodeAvatar = (root, quality, onProgress, limits) =>
    encodeSharedAvatar(root, quality, onProgress, limits, avatarScene);
  const borrowLocalAvatar = (source) => borrowAvatar(source, avatar.annotateShared);
  const pool = new AvatarPool(),
    refs = new Map(),
    offers = new Map(),
    pending = new Map(),
    failedAvatars = new Map();
  const decodingAvatars = new Map();
  let localAvatar = null,
    avatarGeneration = 0,
    approvedRoot = null,
    observedRoot = null,
    observedModel = null,
    observedCustom = null,
    customTimer = 0;
  let approvedChoice = null,
    preferenceRevision = 0,
    restoreChecked = false;
  let encodingAvatar = false,
    encodingAttempt = -1;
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
    return session.isHost ? session.links.get(to) : session.links.values().next().value;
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
          if (session.selfId) routeAvatar({ type: 'avatar-failed', id: session.selfId, to: id, hash });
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
        routeAvatar({ type: 'avatar-wait', id: session.selfId, to: id, hash });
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
      base: { id: session.selfId, to, hash: a.hash },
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
  // 相手から受け取るアバターを片付ける（相手が共有をやめた・変えたとき）。自分が相手へ送っている分は続ける
  function releaseIncomingAvatar(id) {
    if (pending.has(id) && session.selfId)
      routeAvatar({ type: 'avatar-cancel', id: session.selfId, to: id, hash: pending.get(id) });
    clearTransfers(id);
    refs.get(id)?.release();
    refs.delete(id);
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
  // 自分のアバターの共有の有無を知らせる（共有していないときは hash を null にする）
  function announceAvatar() {
    broadcast({
      type: 'avatar-offer',
      id: session.selfId,
      hash: localAvatar?.hash || null,
      mode: localAvatar?.mode || 'local',
      source: localAvatar?.source || null,
      model: avatar.modelId ?? null,
      custom: customValue(),
      // カスタムアバターは転送時点の倍率を基準にし、その後の変更は状態同期で反映する。
      heightScale: avatar.modelId ? 1 : (localAvatar?.heightScale ?? avatar.heightScale)
    });
  }
  const customValue = () => (avatar.modelId && avatar.customization?.value) || null;
  // 色を選んでいる間は続けて変わるため、間隔を空けて知らせる
  function announceCustom() {
    observedCustom = customValue();
    if (customTimer) return;
    customTimer = setTimeout(() => {
      customTimer = 0;
      if (session.selfId) announceAvatar();
    }, 500);
  }
  function getStoredSharingChoice() {
    try {
      return readSharePreference(window.localStorage, sharePreferenceKey);
    } catch {
      return null;
    }
  }
  function storeSharingChoice(value) {
    try {
      writeSharePreference(window.localStorage, value, sharePreferenceKey);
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
      avatar.modelId ||
      localAvatar ||
      encodingAvatar ||
      encodingAttempt === avatarGeneration ||
      !session.selfId ||
      ![...session.links.values()].some((c) => c.open)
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
        localAvatar = { ...a, mode: choice.mode, source, heightScale: avatar.heightScale };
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
    if (avatar.modelId) {
      panel.querySelector('[data-avatar]').value = 'public';
      avatarProgress(t('multiplayer.share.default'));
      return;
    }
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
      if (m.to) send(session.links.get(m.to) || {}, m);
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
  // 標準アバターを手元で読み込んで表示する
  async function loadDefaultAvatar(id, o) {
    pending.set(id, o.hash);
    try {
      const ref = await avatar.defaultAvatars.acquire(o.model);
      try {
        const { custom } = o;
        if (custom) await ref.customize(custom);
        await attachAvatarRef(id, o.hash, ref);
        // 塗り直している間に届いた設定
        if (o.custom !== custom && refs.get(id) === ref) ref.customize(o.custom);
      } catch (error) {
        ref.release();
        throw error;
      }
    } catch (error) {
      console.warn('Default avatar loading failed', error);
      if (pending.get(id) !== o.hash) return;
      pending.delete(id);
      failedAvatars.set(id, o.hash);
    }
  }
  async function requestAvatar(id) {
    const offer = offers.get(id);
    if (offer?.model) {
      if (receiveAvatars && !pending.has(id) && remotes.has(id) && failedAvatars.get(id) !== offer.hash)
        await loadDefaultAvatar(id, offer);
      return;
    }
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
      if (pending.get(id) === o.hash && !refs.has(id) && !receiver.has(id + ':' + o.hash) && !decodingAvatars.has(id)) {
        pending.delete(id);
        if (session.selfId) routeAvatar({ type: 'avatar-cancel', id: session.selfId, to: id, hash: o.hash });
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
        await attachAvatarRef(id, o.hash, borrowLocalAvatar(root));
        avatarProgress(t('multiplayer.share.reused'));
        return;
      } catch (error) {
        console.warn('Local avatar reuse failed', error);
      }
    }
    if (pool.entries.has(o.hash)) {
      installAvatar(id, o.hash).catch((error) => {
        console.warn('Shared avatar reuse failed', error);
        if (pending.get(id) !== o.hash) return;
        pending.delete(id);
        failedAvatars.set(id, o.hash);
      });
      return;
    }
    routeAvatar({
      type: 'avatar-request',
      id: session.selfId,
      to: id,
      hash: o.hash,
      compact: LOW_MEMORY_AVATAR_DEVICE
    });
  }
  async function installAvatar(id, hash, bytes, poolHash = hash) {
    const ref = await pool.acquire(poolHash, bytes);
    try {
      await attachAvatarRef(id, hash, ref);
    } catch (error) {
      ref.release();
      throw error;
    }
  }
  // 受け取ったアバターを整えて、参加者の表示に使う（整える処理は @metaroom/avatar の prepareRemoteAvatar）
  async function attachAvatarRef(id, hash, ref) {
    const offer = offers.get(id);
    // 準備を待つ間に、相手が退出したり別のアバターに変えたりすることがある
    const wanted = () =>
      remotes.has(id) && offer?.hash === hash && offers.get(id) === offer && pending.get(id) === hash;
    if (!wanted()) {
      ref.release();
      return;
    }
    prepareRemoteAvatar(ref, { createController });
    // 受信したモデルの倍率を基準値として保持する。カスタムモデルは転送時点の倍率がGLBに含まれる。
    ref.heightScaleBase = ref.localSource ? avatar.heightScale : clampAvatarHeightScale(offer?.heightScale, 1);
    ref.appliedHeightScale = ref.heightScaleBase;
    ref.baseHeight = ref.height;
    ref.baseHipY = Number.isFinite(ref.rig?.hipY) ? ref.rig.hipY : ref.height * 0.5;
    ref.baseScale = ref.root.scale.clone();
    ref.overhead = createOverheadAnchor(ref.root, ref.rig, ref.height);
    setAvatarBounds(ref);
    const actor = ref.actor || ref.root;
    scene.add(actor);
    // 準備が終わるまでは、仮の姿のまま表示する。自分と同じアバターは、すでに描画しているため準備しない
    if (!ref.localSource && avatar.prepare) {
      try {
        await avatar.prepare(actor);
      } catch (error) {
        console.warn('Remote avatar preparation failed', error);
      }
      if (!wanted()) {
        ref.release();
        actor.removeFromParent();
        return;
      }
      actor.visible = true;
    }
    refs.get(id)?.release();
    refs.set(id, ref);
    remotes.get(id).mesh.visible = false;
    pending.delete(id);
  }

  async function handleAvatar(c, m) {
    if (session.isHost) m = { ...m, id: c.peer };
    if (typeof m.id !== 'string' || m.id.length > 80 || m.id === session.selfId) return;
    if (m.type === 'avatar-offer') {
      if (!members.has(m.id)) return;
      if (m.hash !== null && (!/^[a-f0-9]{64}$/.test(m.hash) || !['public', 'private'].includes(m.mode))) return;
      // 標準アバターは、ハッシュの代わりに id で区別する
      const model = typeof m.model === 'string' && avatar.defaultAvatars?.has(m.model) ? m.model : null;
      // 確かめた項目だけを読み、中継する
      m = {
        type: m.type,
        id: m.id,
        hash: m.hash,
        mode: m.hash === null ? 'local' : m.mode,
        source: typeof m.source === 'string' && m.source.length <= 12000 ? m.source : null,
        model: typeof m.model === 'string' && m.model.length <= 256 ? m.model : null,
        custom: avatar.readAppearanceValue?.(m.custom) ?? null,
        heightScale: clampAvatarHeightScale(m.heightScale, 1)
      };
      if (session.isHost) broadcast(m, c.peer);
      const hash = model ? `model:${model}` : m.hash;
      // 共有していない相手の知らせ（hash: null）は、記録がない状態と同じに扱う
      const known = offers.get(m.id);
      if ((known?.hash ?? null) === hash && (!hash || known.mode === m.mode)) {
        if (model && JSON.stringify(known.custom) !== JSON.stringify(m.custom)) {
          known.custom = m.custom;
          refs.get(m.id)?.customize(m.custom);
        }
        if (hash && !refs.has(m.id) && !pending.has(m.id)) requestAvatar(m.id);
        return;
      }
      releaseIncomingAvatar(m.id);
      const r = remotes.get(m.id);
      if (r) r.mesh.visible = true;
      if (hash) {
        offers.set(m.id, {
          hash,
          model,
          custom: model ? m.custom : null,
          mode: m.mode,
          source: m.source,
          heightScale: m.heightScale
        });
        requestAvatar(m.id);
      }
      return;
    }
    if (typeof m.to !== 'string' || !members.has(m.id)) return;
    if (m.to !== session.selfId) {
      if (session.isHost && session.links.has(m.to)) send(session.links.get(m.to), m);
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
        routeAvatar({ type: 'avatar-wait', id: session.selfId, to: m.id, hash: m.hash });
        return;
      }
      try {
        await startUpload(m.id, m.hash, m.compact === true);
      } catch (error) {
        avatarProgress(t('multiplayer.send.failed', { error: String(error?.message || error) }));
        routeAvatar({ type: 'avatar-failed', id: session.selfId, to: m.id, hash: m.hash });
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
        routeAvatar({ type: 'avatar-cancel', id: session.selfId, to: m.id, hash: m.hash });
        avatarProgress(t('multiplayer.receive.tooLarge'));
        return;
      }
      const meta = { id: m.id, payloadHash: m.payloadHash, iv: m.iv, key: m.key, lastProgress: 0 };
      if (receiver.begin(k, m.size, meta) === 'full') {
        pending.delete(m.id);
        failedAvatars.set(m.id, m.hash);
        routeAvatar({ type: 'avatar-cancel', id: session.selfId, to: m.id, hash: m.hash });
        avatarProgress(t('multiplayer.receive.full'));
      }
      return;
    }
    if (m.type === 'avatar-chunk') {
      const received = receiver.chunk(k, m.offset, m.bytes);
      if (!received) return;
      const transfer = received.transfer;
      if (received.ack)
        routeAvatar({ type: 'avatar-chunk-ack', id: session.selfId, to: m.id, hash: m.hash, offset: transfer.offset });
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
        routeAvatar({ type: 'avatar-ack', id: session.selfId, to: m.id, hash: m.hash, ok: refs.has(m.id) });
      } catch (error) {
        routeAvatar({ type: 'avatar-ack', id: session.selfId, to: m.id, hash: m.hash, ok: false });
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

  // 毎フレーム呼ぶ。自分のアバターが変わったら共有をやり直し、保存した選択があれば戻す
  function update() {
    const modelId = avatar.modelId ?? null;
    if (observedRoot !== avatar.root) {
      for (const [id, ref] of refs) {
        if (ref.localSource) {
          ref.release();
          refs.delete(id);
          const r = remotes.get(id);
          if (r) r.mesh.visible = true;
          // 次の案内を待たず、相手のアバターを受け取り直す
          if (offers.has(id))
            requestAvatar(id).catch((error) => console.warn('Avatar request failed', error));
        }
      }
      observedRoot = avatar.root;
      observedModel = modelId;
      observedCustom = customValue();
      preferenceRevision++;
      restoreChecked = false;
      approvedChoice = null;
      avatarGeneration++;
      localAvatar = null;
      approvedRoot = null;
      panel.querySelector('[data-avatar]').value = 'local';
      announceAvatar();
      if (session.selfId && !modelId) avatarProgress(t('multiplayer.share.recheck'));
    } else if (observedModel !== modelId) {
      // 標準アバターかどうかは、表示した少し後に決まる
      observedModel = modelId;
      observedCustom = customValue();
      if (modelId) panel.querySelector('[data-avatar]').value = 'public';
      announceAvatar();
    } else if (observedCustom !== customValue()) announceCustom();
    if (!restoreChecked && !modelId && observedRoot && avatar.hasSource(observedRoot)) {
      restoreChecked = true;
      void restoreSharingChoice(observedRoot);
    }
    ensureSharePayload();
  }
  // 部屋を離れたときに、送受信中のものと参加者のアバターを片付ける。共有の選択は残す
  function reset() {
    uploadQueue.length = 0;
    avatarUploads.clear();
    receiveAvatars = true;
    avatarGeneration++;
    localAvatar = null;
    approvedRoot = null;
    if (approvedChoice) avatarProgress(t('multiplayer.share.kept'));
    for (const id of offers.keys()) releaseAvatar(id);
  }
  // 表示に失敗したアバターを外す。受け取り直しても失敗するため、別のアバターが届くまで求めない
  function reject(id) {
    refs.get(id)?.release();
    refs.delete(id);
    failedAvatars.set(id, offers.get(id)?.hash);
    const r = remotes.get(id);
    if (r) r.mesh.visible = true;
  }
  function setHeightScale(id, value) {
    const ref = refs.get(id);
    if (!ref) return false;
    const scale = clampAvatarHeightScale(value, ref.appliedHeightScale ?? 1);
    if (Math.abs(scale - (ref.appliedHeightScale ?? 1)) < 0.001) return false;
    const relative = scale / (ref.heightScaleBase || 1);
    ref.root.scale.copy(ref.baseScale).multiplyScalar(relative);
    ref.root.updateMatrixWorld(true);
    ref.controller?.springs?.reset?.();
    ref.height = ref.baseHeight * relative;
    if (ref.rig && Number.isFinite(ref.baseHipY)) ref.rig.hipY = ref.baseHipY * relative;
    if (ref.controller) ref.controller.height = ref.height;
    ref.overhead = createOverheadAnchor(ref.root, ref.rig, ref.height);
    setAvatarBounds(ref);
    ref.appliedHeightScale = scale;
    return true;
  }
  return {
    refs,
    setHeightScale,
    update,
    reset,
    reject,
    release: releaseAvatar,
    announce: announceAvatar,
    receive: handleAvatar,
    // 知らせが届いているのにまだ求めていないアバターを求める
    requestMissing(id) {
      if (offers.has(id) && !refs.has(id) && !pending.has(id)) requestAvatar(id);
    },
    // 後から参加した人に、ほかの参加者の共有を知らせる
    introduce(c) {
      for (const [id, o] of offers)
        if (id !== c.peer) send(c, { type: 'avatar-offer', id, ...o, hash: o.model ? null : o.hash });
    }
  };
}
