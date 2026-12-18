// 近くの操作（調べる・座るなど）。登録先 interactable から近くの操作を選び、案内のボタンに出す。
// 操作 interact（右クリック・キー）で実行する。座っている間は、座ったまま使える操作（seatedOk）だけを、短い届く距離で選ぶ
import * as THREE from 'three';
import { keyLabel } from '../input/key-bindings.js';
import { createActions } from '../interaction/actions.js';
import { keyCapIcon, mouseRightIcon, renderActionPrompt } from '../ui/action-prompt.js';

export function createPlayerInteraction(
  { host, hooks, t, bindings, group, sitState, sitting, seats, isBlocked, camera },
  { button = 'btn-action', standButton = 'btn-sit-sub', reach = 1.5, seatedReach = 0.9, seats: seatActions = true } = {}
) {
  const buttonElement = document.getElementById(button);
  const standElement = document.getElementById(standButton);
  const distanceTo = (target) => Math.hypot(target.x - group.position.x, (target.wz ?? target.z) - group.position.z);
  const icon = () =>
    bindings.interact ? keyCapIcon(keyLabel(bindings.interact)) : mouseRightIcon(t('metaroom.player.rightClick'));
  // カメラの向き（水平）と、プレイヤーから target への向きがなす角の余弦
  const look = new THREE.Vector3();
  const facing = (target) => {
    if (!camera) return 1;
    camera.getWorldDirection(look);
    const dx = target.x - group.position.x,
      dz = (target.wz ?? target.z) - group.position.z;
    const a = Math.hypot(look.x, look.z),
      b = Math.hypot(dx, dz);
    return a < 1e-6 || b < 1e-6 ? 1 : (look.x * dx + look.z * dz) / (a * b);
  };
  const finder = createActions({
    facing,
    registries: host.registries,
    hooks,
    distanceTo,
    reach: () => (sitState.active ? seatedReach : reach),
    accept: (action) => (!sitState.active || action.seatedOk) && hooks.applyFilters('action:accept', true, action),
    // 椅子へ歩いている間・座る途中・立つ途中は、操作を選ばない
    canAct: () => !isBlocked() && (!sitState.active || sitState.phase === 'seated') && hooks.check('action:enabled'),
    onChange(action) {
      if (!buttonElement) return;
      if (action) renderActionPrompt(buttonElement, icon(), action.verb, action.name);
      buttonElement.classList.toggle('hidden', !action);
    }
  });
  buttonElement?.addEventListener('click', () => finder.run());
  if (!host.registries.of('command').has('interact'))
    host.registries.register('command', 'interact', () => finder.run());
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
          available: () => group.position.y <= 0 && hooks.check('player:sit', seat),
          run: () => sitting.sitDown(seat)
        }))
    });
  return {
    ...finder,
    distanceTo,
    update() {
      const action = finder.update();
      const showStand = sitState.phase === 'seated' && !isBlocked() && hooks.check('player:stand');
      if (standElement && standElement.classList.contains('hidden') === showStand)
        standElement.classList.toggle('hidden', !showStand);
      return action;
    }
  };
}
