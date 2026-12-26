import * as THREE from 'three';
import { prepareRemoteAvatar } from '@metaroom/avatar/avatar-remote.js';
import { createAvatarTextures } from '@metaroom/avatar/avatar-textures.js';
import { createControllerFactory } from 'metaroom/avatar/avatar-controller.js';
import { createDefaultAvatars } from 'metaroom/avatar/default-avatars.js';
import { EMOTE_DEFINITIONS } from 'metaroom/plugins/emotes/emotes.js';
import { headLookToward } from 'metaroom/avatar/pose.js';
import { AvatarEntity } from 'metaroom/player/avatar-entity.js';
import { createCharacter } from 'metaroom/player/character.js';
import { createHologram } from 'metaroom/plugins/hologram';
import { loadPref, savePref } from 'metaroom/prefs.js';
import { roomPoint } from './layout.js';
import { avatarPartPosition } from 'metaroom/player/view-camera.js';

const SHOW_RADIUS = 9;
const HIDE_RADIUS = 10;
const VERTICAL_RANGE = 3;
const PICKER_REACH = 4.5;
const PREF_KEY = 'sample:ai-room-npc:avatar';
const CUSTOM_PREF_KEY = 'sample:ai-room-npc:customizations';

export function npcFacingYaw(position, target) {
  if (!position || !target ||
      ![position.x, position.z, target.x, target.z].every(Number.isFinite)) return null;
  const dx = target.x - position.x;
  const dz = target.z - position.z;
  return Math.hypot(dx, dz) < 0.001 ? null : Math.atan2(dx, dz);
}

const EXPRESSIONS_FOR_GESTURE = Object.freeze({
  wave: ['happy', 'joy', 'fun', 'relaxed'],
  cheer: ['happy', 'joy', 'fun'],
  clap: ['happy', 'joy', 'fun', 'relaxed']
});
const GESTURES_FOR_EXPRESSION = Object.freeze({
  happy: ['wave', 'cheer', 'clap'],
  joy: ['cheer', 'clap', 'wave'],
  fun: ['cheer', 'clap'],
  relaxed: ['wave']
});

export function npcExpressionsForGesture(gesture, availableExpressions) {
  return (EXPRESSIONS_FOR_GESTURE[gesture] ?? [])
    .filter(id => availableExpressions?.has?.(id));
}

export function npcGesturesForExpression(expression, availableEmotes) {
  return (GESTURES_FOR_EXPRESSION[expression] ?? [])
    .filter(id => availableEmotes?.has?.(id));
}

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
  invalidate, showToast, text, t, dialog, view, avatarModels = []
}) {
  const models = avatarModels.filter(model => typeof model?.id === 'string' && model.id);
  if (!group?.add || !hooks?.on || !host || !renderer || models.length === 0) return null;

  const modelById = new Map(models.map(model => [model.id, model]));
  let selectedId = loadPref(PREF_KEY, models[0].id, id => modelById.has(id));
  let customizations = loadPref(CUSTOM_PREF_KEY, {}, value =>
    value && typeof value === 'object' && !Array.isArray(value)
  );
  let loadedId = null, loadingId = null, failedId = null;
  let pendingId = null, pendingKind = null;
  let loadVersion = 0, npcVisible = false, selectionSynced = true, disposed = false;
  let ref = null;

  const npcSpot = roomPoint('K', 2, -1.5);
  const pickerSpot = roomPoint('K', 0.1, 1.2);
  const npcPosition = new THREE.Vector3(x + npcSpot.x, 0, z + npcSpot.z);
  const pickerPosition = new THREE.Vector3(x + pickerSpot.x, 1.72, z + pickerSpot.z);
  const facing = Math.atan2(pickerPosition.x - npcPosition.x, pickerPosition.z - npcPosition.z);

  const resolveEmote = (id, params) =>
    localPlayer?.resolveEmote?.(id, params) ?? EMOTE_DEFINITIONS[id] ?? null;
  const npcActor = new THREE.Group();
  const character = createCharacter({ actor: npcActor, resolveEmote });
  const body = new AvatarEntity({
    name: text('npc.name'),
    character,
    position: npcPosition.toArray(),
    yaw: facing
  })._markAdded();
  // This NPC is pushable like other soft AvatarEntity bodies, but only in its own room.
  body.registerBodyCollider(hooks, {
    roomCollision: currentRoom => currentRoom === roomId ? 'soft' : 'none'
  });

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
  const expressionOptions = ['joy', 'happy', 'fun', 'relaxed', 'surprised', 'sad', 'angry', 'jito'];
  const createController = createControllerFactory({ ...(localPlayer ?? {}), resolveEmote });
  const multiplayer = () => host.plugins.get('multiplayer');
  const connected = () => multiplayer()?.isConnected?.() === true;
  const isHost = () => !connected() || multiplayer()?.isHost?.() === true;
  const playerPosition = () => localPlayer?.group?.position ?? null;
  const nearNpc = (radius = SHOW_RADIUS) => {
    const position = playerPosition();
    return !position || isNpcWithinRange(position, body.position, radius);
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
      await next.customize(customizations[id] ?? hooks.applyFilters('avatar:custom', null, id));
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

  async function customizeAvatar() {
    const targetRef = ref;
    const original = targetRef?.customization;
    if (!targetRef || !original || !dialog || typeof t !== 'function') return false;
    const id = selectedId;
    const editor = {
      definition: original.definition,
      get value() { return original.value; },
      set(value) {
        if (ref !== targetRef || targetRef.customization !== original) return;
        original.set(value);
        customizations = { ...customizations, [id]: original.value };
        savePref(CUSTOM_PREF_KEY, customizations);
        invalidate?.();
      }
    };
    const scopedAvatar = {
      name: text('npc.name'),
      root: targetRef.root || targetRef.actor,
      get customization() {
        return ref === targetRef && targetRef.customization === original ? editor : null;
      }
    };
    const focus = () => {
      if (ref !== targetRef || !npcVisible) return null;
      const shown = targetRef.actor || targetRef.root;
      const base = shown.getWorldPosition(new THREE.Vector3());
      const height = targetRef.height ?? 1.6;
      const head = base.clone();
      head.y += height * 0.9;
      return {
        head,
        baseY: base.y,
        height,
        heading: shown.rotation.y,
        partPosition: part => avatarPartPosition(targetRef.rig, height, part)
      };
    };
    const rotate = (dx, dy) => hooks.emit('look:rotate', { dx, dy });
    // The customization UI imports CSS; defer it until a visitor actually opens it
    // so Node-side room tests can import this room without browser-only CSS loaders.
    const { openCustomizeDialog } = await import('metaroom/plugins/avatar-customize/dialog.js');
    return openCustomizeDialog({
      dialog, t, avatar: scopedAvatar, view, rotate, target: focus, hooks
    });
  }

  const unregisterInteraction = host.registries.register('interactable', 'ai-room-npc', {
    stage: 'fallback',
    action: () => npcVisible && group.visible && selectionSynced && ref?.customization
      ? {
          target: body.position,
          reach: 1.4,
          approach: false,
          verb: text('npc.customize'),
          name: text('npc.name'),
          opensUi: true,
          run: customizeAvatar
        }
      : null
  });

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

  let wasAttended = false;
  let socialClock = 0;
  let nextSocialAt = 12 + Math.random() * 8;
  let activeExpression = null;
  let expressionRemaining = 0;
  let gazeYaw = 0;
  let gazePitch = 0;
  const gazeTarget = new THREE.Vector3();

  function playNpcEmote(id) {
    if (!resolveEmote(id)) return false;
    // act() avoids restarting an unchanged request; clear it first so a finished
    // wave/cheer/clap can be played again later.
    body.act(null);
    body.act(id);
    return true;
  }

  function chooseExpression(duration = 2.4, options = expressionOptions) {
    const targets = ref?.controller?.expressionTargets;
    const available = options.filter(id => targets?.has(id));
    activeExpression = available.length
      ? available[Math.floor(Math.random() * available.length)]
      : null;
    expressionRemaining = activeExpression ? duration : 0;
    return activeExpression;
  }

  function updateSocial(dt, visitor) {
    const attentive = Boolean(visitor && isNpcWithinRange(visitor, body.position, 7, VERTICAL_RANGE));
    if (attentive && !wasAttended) {
      playNpcEmote('wave');
      chooseExpression(2.6, npcExpressionsForGesture(
        'wave', new Set(expressionOptions)
      ));
      socialClock = 0;
      nextSocialAt = 12 + Math.random() * 8;
    }

    if (!attentive) {
      if (wasAttended) body.act(null);
      wasAttended = false;
      socialClock = 0;
      activeExpression = null;
      expressionRemaining = 0;
      return;
    }
    wasAttended = true;

    expressionRemaining = Math.max(0, expressionRemaining - dt);
    if (expressionRemaining === 0) activeExpression = null;
    socialClock += dt;
    if (socialClock < nextSocialAt) return;

    socialClock = 0;
    nextSocialAt = 14 + Math.random() * 13;
    chooseExpression(2 + Math.random() * 2);
    const availableEmotes = new Set(
      ['wave', 'cheer', 'clap'].filter(id => Boolean(resolveEmote(id)))
    );
    // Gestures only accompany a compatible positive expression. Sad, angry,
    // surprised, and side-eye moods remain facial reactions, never happy emotes.
    const gestures = npcGesturesForExpression(activeExpression, availableEmotes);
    if (gestures.length && Math.random() < 0.65) {
      const gesture = gestures[Math.floor(Math.random() * gestures.length)];
      if (playNpcEmote(gesture)) {
        const duration = resolveEmote(gesture)?.duration;
        if (activeExpression && Number.isFinite(duration)) expressionRemaining = duration;
      }
    }
  }

  hooks.on('frame', dt => {
    npcVisible = selectionSynced && nearNpc(npcVisible ? HIDE_RADIUS : SHOW_RADIUS);
    ring.visible = npcVisible;
    if (ref) (ref.actor || ref.root).visible = npcVisible;
    if (!npcVisible) {
      wasAttended = false;
      return;
    }
    if (selectedId && loadedId !== selectedId && loadingId !== selectedId && failedId !== selectedId)
      void loadAvatar(selectedId);
    if (!ref) return;

    const visitor = playerPosition();
    body.update(dt);
    if (visitor) {
      const targetYaw = npcFacingYaw(body.position, visitor);
      if (targetYaw !== null) {
        const delta = Math.atan2(Math.sin(targetYaw - body.yaw), Math.cos(targetYaw - body.yaw));
        body.yaw += delta * (1 - Math.exp(-5 * Math.max(0, Math.min(dt, 0.1))));
      }
      const avatar = localPlayer.avatar;
      const face = avatarPartPosition(avatar?.bones, avatar?.height, 'face');
      if (face) gazeTarget.copy(face);
      else gazeTarget.set(visitor.x, visitor.y + (avatar?.height ?? 1.5) * 0.9, visitor.z);
    }
    ring.position.set(body.position.x, 0.025, body.position.z);
    body.place(ref);
    const shown = ref.actor || ref.root;
    const gaze = visitor ? headLookToward(ref.rig, shown, gazeTarget) : { yaw: 0, pitch: 0 };
    gazeYaw = THREE.MathUtils.damp(gazeYaw, gaze.yaw, 6, dt);
    gazePitch = THREE.MathUtils.damp(gazePitch, gaze.pitch, 6, dt);
    updateSocial(dt, visitor);
    body.render(ref, dt, {
      blink: true,
      look: [gazeYaw, gazePitch],
      ...body.action(),
      expression: activeExpression
    });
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
      unregisterInteraction?.();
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
