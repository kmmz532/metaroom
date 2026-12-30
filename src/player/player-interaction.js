// 近くの操作（調べる・座るなど）。登録先 interactable から近くの操作を選び、案内のボタンに出す。
// 操作 interact（右クリック・キー）で実行する。座っている間は、座ったまま使える操作（seatedOk）だけを、短い届く距離で選ぶ
import * as THREE from 'three';
import { InteractionReach, finitePoint, positionOf } from '../interaction/interaction-reach.js';
import { keyLabel } from '../input/key-bindings.js';
import { createActions } from '../interaction/actions.js';
import { SIT_RANGE } from './sitting.js';
import { poseBlocker } from '../world/placement.js';
import { keyCapIcon, mouseRightIcon, renderActionChoices, renderActionPrompt } from '../ui/action-prompt.js';

export function createPlayerInteraction(
  { host, hooks, t, bindings, group, sitState, sitting, seats, spatial = null, colliders = () => [], reachHeight = () => 1, radius = 0.35, isBlocked, camera, view, firstPerson, secondPerson, addButton },
  { button = 'btn-action', standButton = 'btn-sit-sub', reach = 1.5, seatedReach = 0.9, approachRange = 2.5, seats: seatActions = true } = {}
) {
  // 案内のボタン。同じ id の要素がなければ作る。null を指定すると出さない
  const created = [];
  const ensureButton = (id) => {
    if (id === null) return null;
    let element = document.getElementById(id);
    if (!element && addButton) created.push(element = addButton({ area: 'action', id, className: 'hidden' }));
    // 表示の切り替えは class で行うため、HTML の hidden 属性が残っていると出てこない
    element?.removeAttribute?.('hidden');
    element?.classList.add('hidden');
    return element;
  };
  const buttonElement = ensureButton(button);
  const standElement = ensureButton(standButton);
  const listeners = [];
  const hookDisposers = [];
  const registrationDisposers = [];
  let disposed = false;
  const listen = (target, type, handler, options) => {
    target?.addEventListener(type, handler, options);
    if (target) listeners.push(() => target.removeEventListener(type, handler, options));
  };
  const pointA = new THREE.Vector3();
  const pointB = new THREE.Vector3();
  // 操作の候補を選ぶ間は、当たり判定の一覧を1度だけ集める（候補ごとに集め直すと、物の多い部屋で重い）
  let gathered = null;
  const holdColliders = (choose) => {
    const outer = gathered;
    gathered = outer ?? {};
    try { return choose(); } finally { gathered = outer; }
  };
  const reachQuery = new InteractionReach({
    position: () => group.position, reachHeight, colliders: () => (gathered ? (gathered.list ??= colliders()) : colliders())
  });
  const finitePlayerPosition = () => finitePoint(group.position);
  const distanceTo = (target, action) => reachQuery.distanceTo(target, action);
  const icon = () =>
    bindings.interact ? keyCapIcon(keyLabel(bindings.interact)) : mouseRightIcon(t('metaroom.player.rightClick'));
  // カメラの向き（水平）と、プレイヤーから target への向きがなす角の余弦
  const look = new THREE.Vector3();
  const facing = (target, action) => {
    if (!camera) return 1;
    const p = reachQuery.point(target, action, pointB);
    if (!p) return 1;
    // 指している向きで選ぶ入力（VR のコントローラーなど）は、フック action:direction で向きを変える
    look.copy(hooks.applyFilters('action:direction', camera.getWorldDirection(look)));
    if (!finitePlayerPosition()) return 1;
    const dx = p.x - group.position.x, dz = p.z - group.position.z;
    const a = Math.hypot(look.x, look.z), b = Math.hypot(dx, dz);
    if (![look.x, look.z, a, b].every(Number.isFinite)) return 1;
    return a < 1e-6 || b < 1e-6 ? 1 : (look.x * dx + look.z * dz) / (a * b);
  };
  const activeReach = () => (sitState.active ? seatedReach : reach);
  const canAct = () => !isBlocked() && (!sitState.active || sitState.phase === 'seated') && hooks.check('action:enabled');
  const acceptAction = (action) =>
    (!sitState.active || action.seatedOk) && hooks.applyFilters('action:accept', true, action) && reachQuery.hasClearReach(action);
  const eligible = (action) =>
    action.available?.() !== false && hooks.check('action:find') && acceptAction(action);
  const finder = createActions({
    during: holdColliders,
    facing,
    registries: host.registries,
    hooks,
    distanceTo,
    reach: activeReach,
    approachRange,
    accept: acceptAction,
    // 椅子へ歩いている間・座る途中・立つ途中は、操作を選ばない
    canAct,
    onChange(action, choices) {
      if (!buttonElement) return;
      const many = choices.length > 1;
      if (many) showChoices(action, choices);
      else if (action) renderActionPrompt(buttonElement, icon(), action.verb, action.name);
      buttonElement.classList.toggle('hidden', !action || many);
      choicesElement?.classList.toggle('hidden', !many);
    }
  });
  // 1つの物に操作が複数あるときの一覧。案内のボタンの場所に出す
  let choicesElement = null;
  function showChoices(selected, choices) {
    if (!choicesElement) {
      choicesElement = document.createElement('div');
      choicesElement.className = 'action-choices';
      buttonElement.after(choicesElement);
      created.push(choicesElement);
    }
    renderActionChoices(choicesElement, {
      choices, selected, icon, switchLabel: t('metaroom.player.keys.interactNext'),
      switchKey: bindings.interactNext && keyLabel(bindings.interactNext),
      onPick(action) { finder.pick(action); run(); }
    });
  }

  let approaching = null;
  // 自動接近の失敗は黙って消さず、理由付きで通知する（V2-03）。
  const failApproach = (action, reason, detail = {}) => {
    approaching = null;
    hooks.emit('action:approach-failed', { action, reason, ...detail });
    return null;
  };
  const approachPosition = (state, out) => {
    let target = state.action.approachTarget;
    if (typeof target === 'function') target = target(group.position, state.action);
    return target == null ? reachQuery.point(state.action.target, state.action, out) : positionOf(target, out);
  };
  const remaining = (state, out) => {
    const p = approachPosition(state, out);
    if (!p || !finitePlayerPosition()) return Infinity;
    const distance = Math.hypot(p.x - group.position.x, p.z - group.position.z);
    return Number.isFinite(distance) ? distance - state.stopDistance : Infinity;
  };
  function run() {
    if (!canAct()) return null;
    if (approaching) {
      approaching = null;
      return null;
    }
    const selection = finder.findSelection();
    const action = selection?.action;
    if (!action || !eligible(action) || !selection.isCurrent()) return null;
    const margin = action.margin ?? 0;
    const limit = action.reach ?? activeReach();
    const effectiveDistance = distanceTo(action.target, action) - margin;
    if (!Number.isFinite(effectiveDistance)) return null;
    if (action.approach !== false && effectiveDistance > limit && !sitState.active) {
      if (!selection.registered) return null;
      if (effectiveDistance > (action.approachRange ?? approachRange)) return null;
      const customTarget = action.approachTarget !== undefined && action.approachTarget !== null;
      const requestedStop = Number(action.approachStopDistance);
      const state = {
        action,
        selection,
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
      state.range = (action.approachRange ?? approachRange) + 0.25;
      // 宣言された立ち位置そのものが塞がっていたら、押し続ける前に止める。
      // 対象そのものへ寄る接近（既定の接近先や、身体の半径より手前で止まるもの）は対象外。
      if (customTarget && state.stopDistance <= radius) {
        const pose = approachPosition(state, pointB);
        const blocker = pose && poseBlocker([pose.x, group.position.y, pose.z], colliders(), { radius });
        if (blocker) return failApproach(action, 'approach-blocked', { blockerId: blocker.id ?? null });
      }
      if (Number.isFinite(state.lastRemaining) && state.lastRemaining > 0.02) {
        approaching = state;
        return action;
      }
    }
    if (effectiveDistance > limit) return null;
    action.run();
    return action;
  }

  // 自動接近中も通常の移動・当たり判定を使う。手動入力が入ったら自動接近を解除する。
  hookDisposers.push(hooks.filter('input:move', (move) => {
    if (!approaching) return move;
    if (Math.abs(move.forward ?? 0) > 0.12 || Math.abs(move.right ?? 0) > 0.12) {
      approaching = null;
      return move;
    }
    if (!canAct() || sitState.active || !eligible(approaching.action) || !approaching.selection.isCurrent()) {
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
  }));

  hookDisposers.push(hooks.on('portal:enter', () => { approaching = null; }));
  listen(buttonElement, 'click', run);
  if (!host.registries.of('command').has('interact'))
    registrationDisposers.push(host.registries.register('command', 'interact', run));
  if (!host.registries.of('command').has('interactNext'))
    registrationDisposers.push(host.registries.register('command', 'interactNext', () => finder.pickNext()));
  // 座っている間は「立つ」のボタンを出す
  const showStandKey = () =>
    standElement &&
    renderActionPrompt(standElement, keyCapIcon(keyLabel(bindings.sit)), t('metaroom.player.menu.stand'));
  showStandKey();
  hookDisposers.push(hooks.on('keys:change', showStandKey));
  listen(standElement, 'click', () => sitState.active && sitting.standUp());
  // 椅子（seats）に座る操作
  if (seatActions)
    registrationDisposers.push(host.registries.register('interactable', 'seats', {
      action: () =>
        seats().map((seat) => ({
          target: seat,
          // 座れる距離の外からは、そこまで歩いてから座る
          reach: SIT_RANGE,
          verb: t('metaroom.player.menu.sit'),
          name: seat.label ?? '',
          available: () => {
            return (!spatial || spatial.canReachSeat(seat, { horizontalRange: 1.5 })) &&
              hooks.check('player:sit', seat);
          },
          run: () => sitting.sitDown(seat)
        }))
    }));
  // 診断用。登録されている操作と、今の位置から使えるかを返す
  //   state: ready（届く）・approach（近づいて使う）・far・behind・occluded・destroyed・invalid・unavailable
  function inspect() {
    const list = [];
    for (const { id, value: entry } of host.registries.of('interactable').registrations()) {
      let result;
      try { result = entry.action?.(); } catch (error) { list.push({ id, state: 'invalid', error }); continue; }
      for (const action of Array.isArray(result) ? result : [result]) {
        if (!action?.target) continue;
        const point = reachQuery.point(action.target, action, new THREE.Vector3());
        const distance = distanceTo(action.target, action) - (action.margin ?? 0);
        const limit = action.reach ?? activeReach();
        const range = action.approach === false ? limit : Math.max(limit, action.approachRange ?? approachRange);
        const obstacle = reachQuery.obstacle(action);
        const state = !point ? 'invalid' : distance > range ? 'far' : obstacle ? obstacle.reason
          : action.available?.() === false || !acceptAction(action) ? 'unavailable' : distance > limit ? 'approach' : 'ready';
        list.push({ id, action, point, distance, limit, state, blocker: state === 'occluded' ? obstacle.collider : null });
      }
    }
    return list;
  }

  return {
    ...finder,
    inspect,
    distanceTo,
    // 操作する位置までの間に、遮る物がないか
    hasClearReach: (action) => reachQuery.hasClearReach(action),
    run: (...args) => disposed ? null : run(...args),
    cancelApproach() { approaching = null; },
    isApproaching: () => approaching !== null,
    update(dt = 1 / 60) {
      if (disposed) return null;
      const action = finder.update();
      const state = approaching;
      if (state) {
        if (!canAct() || sitState.active || !eligible(state.action) || !state.selection.isCurrent()) {
          approaching = null;
        } else {
          const left = remaining(state, pointB);
          // 近づける距離の外へ動いた対象は、追い続けない
          if (distanceTo(state.action.target, state.action) - (state.action.margin ?? 0) > state.range) failApproach(state.action, 'target-moved');
          else if (left <= 0.02) {
            approaching = null;
            const distance = distanceTo(state.action.target, state.action) - (state.action.margin ?? 0);
            if (distance <= (state.action.reach ?? activeReach()) && state.selection.isCurrent()) state.action.run();
            else failApproach(state.action, 'out-of-reach-on-arrival');
          } else {
            state.elapsed += Math.max(0, dt);
            if (left < state.lastRemaining - 0.004) state.stalled = 0;
            else state.stalled += Math.max(0, dt);
            state.lastRemaining = left;
            // 進めない・対象が遠すぎる場合に、同じ方向へ押し続けない。
            if (state.stalled > 1.2) failApproach(state.action, 'stalled');
            else if (state.elapsed > 15) failApproach(state.action, 'timeout');
          }
        }
      }
      const showStand = sitState.phase === 'seated' && !isBlocked() && hooks.check('player:stand');
      if (standElement && standElement.classList.contains('hidden') === showStand)
        standElement.classList.toggle('hidden', !showStand);
      return action;
    },
    dispose() {
      if (disposed) return false;
      disposed = true;
      approaching = null;
      const failures = [];
      const attempt = (fn) => { try { fn(); } catch (error) { failures.push(error); } };
      for (const remove of listeners.splice(0).reverse()) attempt(remove);
      for (const off of hookDisposers.splice(0).reverse()) attempt(off);
      for (const off of registrationDisposers.splice(0).reverse()) attempt(off);
      buttonElement?.classList.add('hidden');
      standElement?.classList.add('hidden');
      for (const element of created) attempt(() => element.remove());
      if (failures.length) throw new AggregateError(failures, 'Player interaction disposal was incomplete');
      return true;
    }
  };
}
