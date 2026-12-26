import * as THREE from 'three';
import { prepareRemoteAvatar } from '@metaroom/avatar/avatar-remote.js';
import { createAvatarTextures } from '@metaroom/avatar/avatar-textures.js';
import { createControllerFactory } from 'metaroom/avatar/avatar-controller.js';
import { createDefaultAvatars } from 'metaroom/avatar/default-avatars.js';
import { AvatarEntity } from 'metaroom/player/avatar-entity.js';
import { createHologram } from 'metaroom/plugins/hologram/index.js';
import { loadPref, savePref } from 'metaroom/prefs.js';
import { roomPoint } from './layout.js';

const SHOW_RADIUS = 9;
const HIDE_RADIUS = 10;
const VERTICAL_RANGE = 3;
const PICKER_REACH = 4.5;
const PREF_KEY = 'sample:ai-room-npc:avatar';

export function isNpcWithinRange(playerPosition, npcPosition, radius = SHOW_RADIUS, verticalRange = VERTICAL_RANGE) {
  if (!playerPosition || !npcPosition ||
      ![playerPosition.x, playerPosition.y, playerPosition.z,
        npcPosition.x, npcPosition.y, npcPosition.z, radius, verticalRange].every(Number.isFinite) ||
      radius < 0 || verticalRange < 0) return false;
  const dx = playerPosition.x - npcPosition.x;
  const dz = playerPosition.z - npcPosition.z;
  return dx * dx + dz * dz <= radius * radius &&
    Math.abs(playerPosition.y - npcPosition.y) <= verticalRange;
}

function discardAvatar(ref) {
  if (!ref) return;
  (ref.actor || ref.root)?.removeFromParent?.();
  ref.release?.();
}

export function installAiRoomNpc({
  roomId, x, z, group, hooks, host, localPlayer, renderer, camera,
  invalidate, showToast, text, avatarModels = []
}) {
  const models = avatarModels.filter(model => typeof model?.id === 'string' && model.id);
  if (!group?.add || !hooks?.on || !host || !renderer || models.length === 0) return null;

  const modelById = new Map(models.map(model => [model.id, model]));
  let selectedId = loadPref(PREF_KEY, models[0].id, id => modelById.has(id));
  let loadedId = null, loadingId = null, failedId = null;
  let pendingId = null, pendingKind = null;
  let loadVersion = 0, npcVisible = false, selectionSynced = true, disposed = false;
  let ref = null;

  const npcSpot = roomPoint('K', 2, -1.5);
  const pickerSpot = roomPoint('K', 0.1, 1.2);
  const npcPosition = new THREE.Vector3(x + npcSpot.x, 0, z + npcSpot.z);
  const pickerPosition = new THREE.Vector3(x + pickerSpot.x, 1.72, z + pickerSpot.z);
  const facing = Math.atan2(pickerPosition.x - npcPosition.x, pickerPosition.z - npcPosition.z);

  const body = new AvatarEntity({
    name: text('npc.name'),
    actor: new THREE.Group(),
    position: npcPosition.toArray(),
    yaw: facing
  })._markAdded();

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.58, 0.68, 48),
    new THREE.MeshBasicMaterial({
      color: 0x58c8dc, transparent: true, opacity: 0.58,
      side: THREE.DoubleSide, depthWrite: false
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(npcPosition.x, 0.025, npcPosition.z);
  ring.visible = false;
  group.add(ring);

  const textures = createAvatarTextures({
    anisotropy: () => renderer.capabilities.getMaxAnisotropy()
  });
  const pool = createDefaultAvatars({
    models,
    appearance: () => hooks.applyFilters('avatar:appearance', null),
    prepare: () => ({ textures, anisotropy: renderer.capabilities.getMaxAnisotropy() })
  });
  const createController = createControllerFactory(localPlayer ?? {});
  const multiplayer = () => host.plugins.get('multiplayer');
  const connected = () => multiplayer()?.isConnected?.() === true;
  const isHost = () => !connected() || multiplayer()?.isHost?.() === true;
  const playerPosition = () => localPlayer?.group?.position ?? null;
  const nearNpc = (radius = SHOW_RADIUS) => {
    const position = playerPosition();
    return !position || isNpcWithinRange(position, npcPosition, radius);
  };
  const sendState = avatarId => {
    if (connected() && isHost())
      hooks.emit('multiplayer:send', 'ai-room-npc:state', { avatarId });
  };
  const modelName = id => modelById.get(id)?.name ?? id ?? '';

  let picker;
  const drawPicker = () => {
    if (!picker) return;
    const status = !selectionSynced ? text('npc.syncing')
      : pendingKind === 'request' ? text('npc.requesting', { name: modelName(pendingId) })
      : loadingId ? text('npc.loading', { name: modelName(loadingId) })
      : failedId === selectedId ? text('npc.loadFailed')
      : text('npc.current', { name: modelName(selectedId) });
    const elements = [
      { type: 'text', text: text('npc.title'), size: 'title', align: 'center' },
      { type: 'text', text: status, size: 'small', align: 'center' }
    ];
    for (let i = 0; i < models.length; i += 2) {
      elements.push({
        type: 'row',
        children: models.slice(i, i + 2).map(model => ({
          type: 'button',
          label: `${model.name ?? model.id}${selectedId === model.id ? ' ✓' : ''}`,
          tone: selectedId === model.id ? 'success' : 'normal',
          disabled: pendingKind === 'request',
          onClick: () => chooseModel(model.id)
        }))
      });
    }
    elements.push({ type: 'text', text: text('npc.hint'), size: 'small', align: 'center' });
    picker.setContent({ elements });
    invalidate?.();
  };

  picker = createHologram({
    group, position: pickerPosition, rotationY: 0,
    width: 3.5, height: 2.65, reach: PICKER_REACH,
    accent: '#58c8dc', camera, floating: false, hooks,
    canClick: () => {
      const position = playerPosition();
      if (!position) return true;
      const dx = position.x - pickerPosition.x;
      const dz = position.z - pickerPosition.z;
      return dx * dx + dz * dz <= PICKER_REACH * PICKER_REACH &&
        Math.abs(position.y - pickerPosition.y) <= 2.5;
    }
  });

  async function loadAvatar(id) {
    if (disposed || !modelById.has(id) || loadedId === id || loadingId === id || failedId === id) return;
    const version = ++loadVersion;
    loadingId = id;
    pendingId = id;
    pendingKind = 'loading';
    drawPicker();
    let next = null;
    try {
      next = await pool.acquire(id);
      await next.customize(hooks.applyFilters('avatar:custom', null, id));
      prepareRemoteAvatar(next, { createController });
      const nextRoot = next.actor || next.root;
      nextRoot.visible = false;
      group.add(nextRoot);
      await localPlayer?.avatar?.prepare?.(nextRoot);
      if (disposed || version !== loadVersion || selectedId !== id || !selectionSynced) {
        discardAvatar(next);
        next = null;
        return;
      }
      const previous = ref;
      ref = next;
      next = null;
      loadedId = id;
      loadingId = failedId = pendingId = pendingKind = null;
      body.place(ref);
      (ref.actor || ref.root).visible = npcVisible && group.visible;
      discardAvatar(previous);
      drawPicker();
      invalidate?.();
    } catch (error) {
      discardAvatar(next);
      if (version !== loadVersion || disposed) return;
      loadingId = null;
      failedId = id;
      if (pendingId === id) pendingId = pendingKind = null;
      console.error('AI room NPC avatar load failed', error);
      showToast?.(text('npc.loadFailed'));
      drawPicker();
    }
  }

  function adoptSelection(id, { persist = false, broadcast = false } = {}) {
    if (!modelById.has(id)) return;
    if (selectedId !== id) {
      loadVersion++;
      loadingId = null;
      failedId = null;
    } else if (failedId === id) {
      failedId = null;
    }
    selectedId = id;
    pendingId = pendingKind = null;
    if (persist) savePref(PREF_KEY, id);
    drawPicker();
    if (selectionSynced && nearNpc()) void loadAvatar(id);
    if (broadcast) sendState(id);
    invalidate?.();
  }

  function chooseModel(id) {
    if (!modelById.has(id) || pendingKind === 'request') return;
    if (connected() && !isHost()) {
      pendingId = id;
      pendingKind = 'request';
      drawPicker();
      hooks.emit('multiplayer:send', 'ai-room-npc:request-avatar', { avatarId: id });
      return;
    }
    adoptSelection(id, { persist: true, broadcast: connected() && isHost() });
  }

  hooks.on('multiplayer:event', (name, data, { id } = {}) => {
    const mp = multiplayer();
    if (!mp?.isConnected?.()) return;
    if (mp.isHost?.()) {
      if (!mp.members?.().includes(id)) return;
      if (name === 'ai-room-npc:request-sync') sendState(selectedId);
      else if (name === 'ai-room-npc:request-avatar' && modelById.has(data?.avatarId))
        adoptSelection(data.avatarId, { persist: true, broadcast: true });
      return;
    }
    if (id !== mp.hostId?.() || name !== 'ai-room-npc:state' || !modelById.has(data?.avatarId)) return;
    selectionSynced = true;
    adoptSelection(data.avatarId);
  });

  hooks.on('room:enter', ({ id } = {}) => {
    if (id !== roomId) return;
    if (connected() && !isHost()) {
      selectionSynced = false;
      npcVisible = false;
      loadVersion++;
      loadingId = null;
      if (ref) (ref.actor || ref.root).visible = false;
      drawPicker();
      hooks.emit('multiplayer:send', 'ai-room-npc:request-sync', {});
    } else {
      selectionSynced = true;
      invalidate?.();
    }
  });
  hooks.on('room:leave', ({ id } = {}) => {
    if (id !== roomId) return;
    npcVisible = false;
    ring.visible = false;
    if (ref) (ref.actor || ref.root).visible = false;
  });

  hooks.on('frame', dt => {
    npcVisible = selectionSynced && nearNpc(npcVisible ? HIDE_RADIUS : SHOW_RADIUS);
    ring.visible = npcVisible;
    if (ref) (ref.actor || ref.root).visible = npcVisible;
    if (!npcVisible) return;
    if (selectedId && loadedId !== selectedId && loadingId !== selectedId && failedId !== selectedId)
      void loadAvatar(selectedId);
    if (!ref) return;
    body.update(dt);
    body.place(ref);
    body.render(ref, dt, { blink: true, look: [0, 0], ...body.action() });
    for (const material of ref.animatedMaterials ?? []) material.update(dt);
  }, {
    active: () => group.visible && selectionSynced &&
      (npcVisible || nearNpc(SHOW_RADIUS))
  });

  drawPicker();
  return {
    position: npcPosition,
    dispose() {
      if (disposed) return false;
      disposed = true;
      loadVersion++;
      picker.dispose();
      discardAvatar(ref);
      ref = null;
      body.dispose();
      group.remove(ring);
      ring.geometry.dispose();
      ring.material.dispose();
      textures.retire();
      textures.release();
      invalidate?.();
      return true;
    }
  };
}
