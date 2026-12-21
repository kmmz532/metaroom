// 設定画面の「表示」「アバター」「操作」の節
import { TOP_BAR_MODES } from '../ui/frame.js';
import { MOTION_MODES, reducedMotion } from '../reduced-motion.js';
import { INPUT_MODES } from './input-modes.js';
import { UI_SCALES, uiScale } from '../ui/ui-scale.js';
import { resetPrefs } from '../prefs.js';
import { getAutoBlinkEnabled, toggleAutoBlink } from '@metaroom/avatar/avatar-expression-state.js';

export function registerPlayerSettings({
  host,
  t,
  order,
  view,
  look,
  touchUi,
  frame,
  display,
  setArms,
  toggleHeadLook,
  toggleBrowOverlay,
  faceTracking,
  inputModes
}) {
  uiScale.apply();
  const disposers = [];
  disposers.push(host.settings.add({
    id: 'view',
    order,
    label: t('metaroom.player.settings.view'),
    icon: 'eye',
    items: () => [
      {
        type: 'range',
        label: t('metaroom.player.settings.fov'),
        min: 50,
        max: 90,
        step: 1,
        value: view.firstPersonFov,
        set: (v) => view.setFirstPersonFov(Number(v)),
        format: (v) => `${v}°`
      },
      { type: 'toggle', label: t('metaroom.player.settings.hands'), value: () => display.arms, set: setArms },
      {
        type: 'select',
        label: t('metaroom.player.settings.touchUi'),
        options: Object.fromEntries(
          ['auto', 'on', 'off'].map((mode) => [mode, t(`metaroom.player.settings.touchUi.${mode}`)])
        ),
        value: () => touchUi.state.mode,
        set: (mode) => touchUi.setMode(mode)
      },
      {
        type: 'select',
        label: t('metaroom.player.settings.topBar'),
        options: Object.fromEntries(
          TOP_BAR_MODES.map((mode) => [mode, t(`metaroom.player.settings.topBar.${mode}`)])
        ),
        value: () => frame.topBarMode(),
        set: (mode) => frame.setTopBarMode(mode)
      },
      {
        type: 'select',
        label: t('metaroom.player.settings.uiScale'),
        options: Object.fromEntries(UI_SCALES.map((v) => [v, `${Math.round(v * 100)}%`])),
        value: () => String(uiScale.value),
        set: (v) => uiScale.set(v)
      },
      {
        type: 'select',
        label: t('metaroom.player.settings.motion'),
        note: t('metaroom.player.settings.motionNote'),
        options: Object.fromEntries(MOTION_MODES.map((mode) => [mode, t(`metaroom.player.settings.motion.${mode}`)])),
        value: () => reducedMotion.mode,
        set: (mode) => reducedMotion.setMode(mode)
      },
      {
        type: 'button',
        label: t('metaroom.player.settings.reset'),
        note: t('metaroom.player.settings.resetNote'),
        button: t('metaroom.player.settings.resetButton'),
        run() {
          if (!confirm(t('metaroom.player.settings.resetConfirm'))) return;
          // アバター・表示名・キーの割り当てなど、自分で作ったものは残す
          resetPrefs((name) => /avatar|name|bindings|model|custom|companion|expression|emote/.test(name));
          location.reload();
        }
      }
    ]
  });
  }));
  disposers.push(host.settings.add({
    id: 'avatar',
    order: order + 1,
    label: t('metaroom.player.settings.avatar'),
    icon: 'user',
    items: () => [
      {
        type: 'toggle',
        label: t('metaroom.player.settings.blink'),
        value: getAutoBlinkEnabled,
        set: () => toggleAutoBlink()
      },
      {
        type: 'toggle',
        label: t('metaroom.player.settings.headLook'),
        value: () => display.headLook,
        set: toggleHeadLook
      },
      {
        type: 'toggle',
        label: t('metaroom.player.settings.brow'),
        value: () => display.brow,
        set: toggleBrowOverlay
      },
      {
        type: 'toggle',
        label: t('metaroom.player.settings.webcam'),
        note: t('metaroom.player.settings.webcamNote'),
        value: faceTracking.enabled,
        set: () => faceTracking.toggle()
      }
    ]
  });
  }));
  disposers.push(host.settings.add({
    id: 'controls',
    order: 35,
    label: t('metaroom.player.settings.controls'),
    icon: 'computer-mouse',
    items: () => [
      {
        type: 'range',
        label: t('metaroom.player.settings.sensitivity'),
        min: 0.2,
        max: 3,
        step: 0.1,
        value: () => look.state.sensitivity,
        set: (v) => look.setSensitivity(v),
        format: (v) => `×${v.toFixed(1)}`
      },
      {
        type: 'toggle',
        label: t('metaroom.player.settings.invertY'),
        value: () => look.state.invertY,
        set: () => look.toggleInvertY()
      },
      ...['sneak', 'sprint'].map((name) => ({
        type: 'select',
        label: t(`metaroom.player.settings.inputMode.${name}`),
        options: Object.fromEntries(INPUT_MODES.map((mode) => [mode, t(`metaroom.player.settings.inputMode.${mode}`)])),
        value: () => inputModes.mode(name),
        set: (mode) => inputModes.setMode(name, mode)
      }))
    ]
  }));
  return () => {
    for (const dispose of disposers.splice(0).reverse()) dispose();
  };
}
