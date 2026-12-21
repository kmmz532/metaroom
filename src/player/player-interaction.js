// 近くの操作（調べる・座るなど）。登録先 interactable から近くの操作を選び、案内のボタンに出す。
// 操作 interact（右クリック・キー）で実行する。座っている間は、座ったまま使える操作（seatedOk）だけを、短い届く距離で選ぶ
import * as THREE from 'three';
import { closestInteractionPoint } from '../interaction/geometry.js';
import { keyLabel } from '../input/key-bindings.js';
import { createActions } from '../interaction/actions.js';
import { keyCapIcon, mouseRightIcon, renderActionPrompt } from '../ui/action-prompt.js';

// Interactions are local to a floor. Keep horizontal reach for ordinary objects,
// but reject targets on another storey before they can be selected or approached.
export function interactionDistance(player, target, maxVerticalDistance = 1.75) {
  if (!player || !target ||
      ![player.x, player.y, player.z, target.x, target.y, target.z].every(Number.isFinite)) return Infinity;
  if (Math.abs(target.y - player.y) > maxVerticalDistance) return Infinity;
  return Math.hypot(target.x - player.x, target.z - player.z);
}

export function createPlayerInteraction(
  { host, hooks, t, bindings, group, sitState, sitting, seats, spatial = null, isBlocked, camera, view, firstPerson, secondPerson },
  { button = 'btn-action', standButton = 'btn-sit-sub', reach = 1.5, seatedReach = 0.9, approachRange = 2.5, seats: seatActions = true } = {}
) {
  const buttonElement = document.getElementById(button);
  const standElement = document.getElementById(standButton);
  const pointA = new THREE.Vector3();
  const pointB = new THREE.Vector3();
  const finitePoint = (point) =>
    point && Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
  const finitePlayerPosition = () => finitePoint(group.position);
  const positionOf = (target, out) => {
    if (typeof target === 'function') target = target();
    if (!target) return null;
    if (typeof target.getWorldPosition === 'function') {
      const point = target.getWorldPosition(out) ?? out;
      return finitePoint(point) ? point : null;
    }
    const p = target.position ?? target;
    if (!p || typeof p !== 'object') return null;
    const z = p.wz ?? p.z;
    if (!Number.isFinite(p.x) || !Number.isFinite(z)) return null;
    // Seats describe their world-space height as seatY rather than y.
    const y = Number.isFinite(p.y) ? p.y : Number.isFinite(p.seatY) ? p.seatY : 0;
    return out.set(p.x, y, z);
  };
  const actionPoint = (target, action, out) => {
    if (action?.interactionBounds == null) return positionOf(target, out);
    const bounds = typeof action.interactionBounds === 'function' ? action.interactionBounds() : action.interactionBounds;
    const anchor = positionOf(target, out);
    return closestInteractionPoint(group.position, bounds, out, anchor?.y ?? 0);
  };
  const distanceTo = (target, action) => {
    const p = actionPoint(target, action, pointA);
    if (!p || !finitePlayerPosition()) return Infinity;
    return interactionDistance(group.position, p);
  };
  const icon = () =>
    bindings.interact ? keyCapIcon(keyLabel(bindings.interact)) : mouseRightIcon(t('metaroom.player.rightClick'));
  // カメラの向き（水平）と、プレイヤーから target への向きがなす角の余弦
  const look = new THREE.Vector3();
  const facing = (target, action) => {
    if (!camera) return 1;
    const p = actionPoint(target, action, pointB);
    if (!p) return 1;
    camera.getWorldDirection(look);
    if (!finitePlayerPosition()) return 1;
    const dx = p.x - group.position.x, dz = p.z - group.position.z;
    const a = Math.hypot(look.x, look.z), b = Math.hypot(dx, dz);
    if (![look.x, look.z, a, b].every(Number.isFinite)) return 1;
    return a < 1e-6 || b < 1e-6 ? 1 : (look.x * dx + look.z * dz) / (a * b);
  };
  const activeReach = () => (sitState.active ? seatedReach : reach);
  const canAct = () => !isBlocked() && (!sitState.active || sitState.phase === 'seated') && hooks.check('action:enabled');
  const finder = createActions({
    facing,
    registries: host.registries,
    hooks,
    distanceTo,
    reach: activeReach,
    approachRange,
    accept: (action) => (!sitState.active || action.seatedOk) && hooks.applyFilters('action:accept', true, action),
    // 椅子へ歩いている間・座る途中・立つ途中は、操作を選ばない
    canAct,
    onChange(action) {
      if (!buttonElement) return;
      if (action) renderActionPrompt(buttonElement, icon(), action.verb, action.name);
      buttonElement.classList.toggle('hidden', !action);
    }
  });

  let approaching = null;
  const approachPosition = (state, out) => {
    let target = state.action.approachTarget;
    if (typeof target === 'function') target = target(group.position, state.action);
    return target == null ? actionPoint(state.action.target, state.action, out) : positionOf(target, out);
  };
  const remaining = (state, out) => {
    const p = approachPosition(state, out);
    if (!p || !finitePlayerPosition()) return Infinity;
    const distance = Math.hypot(p.x - group.position.x, p.z - group.position.z);
    return Number.isFinite(distance) ? distance - state.stopDistance : Infinity;
  };
  function faceTarget(action) {
    const p = actionPoint(action.target, action, pointB);
    if (!p || !finitePlayerPosition()) return;
    if (Math.hypot(p.x - group.position.x, p.z - group.position.z) < 1e-6) return;
    const yaw = Math.atan2(p.x - group.position.x, p.z - group.position.z);
    if (!Number.isFinite(yaw)) return;
    group.rotation.y = yaw;
    if (firstPerson?.()) view?.setYaw?.(yaw);
  }
  function execute(action) {
    faceTarget(action);
    action.run();
  }
  function run() {
    if (!canAct()) return null;
    if (approaching) {
      approaching = null;
      return null;
    }
    const action = finder.find();
    if (!action) return null;
    const margin = action.margin ?? 0;
    const limit = action.reach ?? activeReach();
    const effectiveDistance = distanceTo(action.target, action) - margin;
    if (action.approach !== false && effectiveDistance > limit && !sitState.active) {
      const customTarget = action.approachTarget !== undefined && action.approachTarget !== null;
      const requestedStop = Number(action.approachStopDistance);
      const state = {
        action,
        stopDistance: Number.isFinite(requestedStop)
          ? Math.max(0.05, requestedStop)
          : customTarget
            ? 0.2
            : Math.max(0.12, limit + margin - 0.08),
        stalled: 0,
        elapsed: 0,
        lastRemaining: Infinity
      };
      state.lastRemaining = remaining(state, pointB);
      if (Number.isFinite(state.lastRemaining) && state.lastRemaining > 0.02) {
        approaching = state;
        return action;
      }
    }
    if (effectiveDistance > limit) return null;
    execute(action);
    return action;
  }

  // 自動接近中も通常の移動・当たり判定を使う。手動入力が入ったら自動接近を解除する。
  hooks.filter('input:move', (move) => {
    if (!approaching) return move;
    if (Math.abs(move.forward ?? 0) > 0.12 || Math.abs(move.right ?? 0) > 0.12) {
      approaching = null;
      return move;
    }
    if (!canAct() || sitState.active || approaching.action.available?.() === false) {
      approaching = null;
      return move;
    }
    const p = approachPosition(approaching, pointA);
    if (!p) {
      approaching = null;
      return move;
    }
    if (!finitePlayerPosition()) {
      approaching = null;
      return move;
    }
    const dx = p.x - group.position.x, dz = p.z - group.position.z;
    const distance = Math.hypot(dx, dz);
    const yaw = view?.state?.yaw ?? group.rotation.y;
    if (!Number.isFinite(distance) || distance < 1e-8 || !Number.isFinite(yaw)) {
      approaching = null;
      return move;
    }
    if (distance <= approaching.stopDistance) return { forward: 0, right: 0 };
    const sign = secondPerson?.() ? -1 : 1;
    return {
      forward: ((dx * Math.sin(yaw) + dz * Math.cos(yaw)) / distance) * sign,
      right: ((-dx * Math.cos(yaw) + dz * Math.sin(yaw)) / distance) * sign
    };
  });

  hooks.on('portal:enter', () => { approaching = null; });
  buttonElement?.addEventListener('click', run);
  if (!host.registries.of('command').has('interact'))
    host.registries.register('command', 'interact', run);
  // 座っている間は「立つ」のボタンを出す
  const showStandKey = () =>
    standElement &&
    renderActionPrompt(standElement, keyCapIcon(keyLabel(bindings.sit)), t('metaroom.player.menu.stand'));
  showStandKey();
  hooks.on('keys:change', showStandKey);
  standElement?.addEventListener('click', () => sitState.active && sitting.standUp());
  // 椅子（seats）に座る操作
  if (seatActions)
    host.registries.register('interactable', 'seats', {
      action: () =>
        seats().map((seat) => ({
          target: seat,
          margin: 0.1,
          verb: t('metaroom.player.menu.sit'),
          name: seat.label ?? '',
          available: () => {
            return (!spatial || spatial.canReachSeat(seat, { horizontalRange: 1.5 })) &&
              hooks.check('player:sit', seat);
          },
          run: () => sitting.sitDown(seat)
        }))
    });
  return {
    ...finder,
    distanceTo,
    run,
    cancelApproach() { approaching = null; },
    isApproaching: () => approaching !== null,
    update(dt = 1 / 60) {
      const action = finder.update();
      const state = approaching;
      if (state) {
        if (!canAct() || isBlocked() || sitState.active) {
          approaching = null;
        } else {
          const left = remaining(state, pointB);
          if (left <= 0.02) {
            approaching = null;
            const distance = distanceTo(state.action.target, state.action) - (state.action.margin ?? 0);
            if (distance <= (state.action.reach ?? activeReach()) &&
                state.action.available?.() !== false && hooks.check('action:find') &&
                hooks.applyFilters('action:accept', true, state.action)) execute(state.action);
          } else {
            state.elapsed += Math.max(0, dt);
            if (left < state.lastRemaining - 0.004) state.stalled = 0;
            else state.stalled += Math.max(0, dt);
            state.lastRemaining = left;
            // 進めない・対象が遠すぎる場合に、同じ方向へ押し続けない。
            if (state.stalled > 1.2 || state.elapsed > 15) approaching = null;
          }
        }
      }
      const showStand = sitState.phase === 'seated' && !isBlocked() && hooks.check('player:stand');
      if (standElement && standElement.classList.contains('hidden') === showStand)
        standElement.classList.toggle('hidden', !showStand);
      return action;
    }
  };
}
