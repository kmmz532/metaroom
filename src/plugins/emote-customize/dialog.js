// エモートのカスタマイズの画面。アバターに重ねた点のドラッグか、関節ごとのスライダーでポーズを作り、
// 複数のコマを並べて動きにする。できた動きはプリセットとして登録する
import { JOINT_NAMES } from '../../avatar/joint-pose.js';
import { stopEmote } from '../../avatar/pose.js';
import { bindChoices, createPresetEditor } from '../../ui/presets.js';
import { createSlider, openBesideAvatar } from '../../ui/side-dialog.js';
import { createElement as el } from '../../util.js';
import { createHandles } from './handles.js';
import {
  anglesOf,
  decodeMotion,
  emptyMotion,
  encodeMotion,
  fromQuaternion,
  isTrunk,
  MAX_FRAMES,
  MAX_REPEAT,
  mirrorFrame,
  motionDefinition,
  motionDuration,
  rotationOf,
  STEP_RANGE,
  toQuaternion
} from './motion.js';

const PREVIEW_ID = 'emote-customize:preview';

// draft: 編集中の内容 { motion, frame, joint, id, name }（閉じても残す）
// store: プリセットの保存先（ui/presets.js の createPresetStore。値は encodeMotion の文字列）
export function openEmoteDialog({ dialog, t, hooks, canvas, player, rotate, draft, store, showToast }) {
  const text = (key, params) => t(`emoteCustomize.${key}`, params);
  const body = el('div', 'side-dialog');
  const refreshers = [];
  let playing = null; // 再生中の動きの定義
  let playStart = 0;
  let angles = null; // スライダーで決めた値。回転からは一意に戻せないため、ほかの変更があるまで保つ
  const refresh = () => {
    for (const update of refreshers) update();
  };
  const frame = () => draft.motion.frames[draft.frame];
  const rotation = (name) => toQuaternion(frame()[name] ?? [0, 0, 0]);
  const currentAngles = () => angles ?? anglesOf(draft.joint, rotation(draft.joint));

  function edit(change) {
    playing = null;
    angles = null;
    change();
    refresh();
  }
  function setRotations(rotations) {
    for (const [name, value] of Object.entries(rotations)) frame()[name] = fromQuaternion(value);
  }
  function select(joint) {
    draft.joint = joint;
    angles = null;
    refresh();
  }

  // 編集中のコマか、再生中の動きをアバターに表示する動作
  const preview = {
    duration: Number.POSITIVE_INFINITY,
    joints: (time) =>
      playing
        ? playing.joints((time - playStart) % playing.duration)
        : Object.fromEntries(JOINT_NAMES.filter((name) => frame()[name]).map((name) => [name, rotation(name)])),
    grip: (time) => (playing ? playing.grip((time - playStart) % playing.duration) : (frame().grip ?? 0))
  };

  // ---- 部品 ----
  function button(group, label, run, { pressed, disabled, className = '' } = {}) {
    const element = el('button', className, { type: 'button', textContent: label });
    element.addEventListener('click', run);
    refreshers.push(() => {
      if (pressed) element.setAttribute('aria-pressed', String(pressed()));
      if (disabled) element.disabled = disabled();
    });
    group.append(element);
    return element;
  }
  function row(key, className = '') {
    const section = el('div', 'side-dialog-row');
    const group = el('div', `side-dialog-choices ${className}`);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', text(key));
    section.append(el('span', '', { textContent: text(key) }), group);
    body.append(section);
    return group;
  }
  function slider(parent, options) {
    const item = createSlider(options);
    refreshers.push(item.refresh);
    parent.append(item.element);
    return item;
  }
  const presetEditor = createPresetEditor({
    t,
    store,
    draft,
    value: () => encodeMotion(draft.motion),
    onLoad: (value) =>
      edit(() => Object.assign(draft, { motion: value ? decodeMotion(value) : emptyMotion(), frame: 0 })),
    defaultName: (number) => text('defaultName', { number }),
    showToast
  });
  refreshers.push(presetEditor.refresh);
  body.append(presetEditor.element);

  // ---- 関節 ----
  const joints = row('joints', 'emote-customize-joints');
  for (const joint of JOINT_NAMES)
    button(joints, text(`joint.${joint}`), () => select(joint), { pressed: () => draft.joint === joint });
  const bends = el('div', 'side-dialog-row');
  for (const [i, key] of ['bend', 'side', 'twist'].entries()) {
    const item = slider(bends, {
      label: text(key),
      min: -180,
      max: 180,
      value: () => currentAngles()[i],
      format: (value) => `${value}°`,
      onInput: (value) => {
        const next = currentAngles().map((v, k) => (k === i ? value : v));
        edit(() => {
          setRotations({ [draft.joint]: rotationOf(draft.joint, next) });
          angles = next;
        });
      }
    });
    if (key === 'bend')
      refreshers.push(() => item.setLabel(text(/Lower(Arm|Leg)$/.test(draft.joint) ? 'fold' : 'bend')));
  }
  const grip = slider(bends, {
    label: text('grip'),
    min: 0,
    max: 100,
    value: () => Math.round((frame().grip ?? 0) * 100),
    format: (value) => `${value}%`,
    onInput: (value) =>
      edit(() => {
        frame().grip = value / 100;
      })
  });
  refreshers.push(() => {
    grip.element.hidden = draft.joint !== 'rightHand';
  });
  const tools = el('div', 'side-dialog-choices');
  const copySide = () => Object.assign(frame(), mirrorFrame({ [draft.joint]: frame()[draft.joint] ?? [0, 0, 0] }));
  button(tools, text('copySide'), () => edit(copySide), { disabled: () => isTrunk(draft.joint) });
  button(tools, text('resetJoint'), () => edit(() => delete frame()[draft.joint]), {
    disabled: () => !frame()[draft.joint]
  });
  bends.append(tools);
  body.append(bends);

  // ---- コマ ----
  const frames = () => draft.motion.frames;
  refreshers.push(
    bindChoices(row('frames'), () =>
      frames().map((_, i) => ({
        label: String(i + 1),
        pressed: i === draft.frame && !playing,
        run: () =>
          edit(() => {
            draft.frame = i;
          })
      }))
    )
  );
  const frameTools = el('div', 'side-dialog-choices');
  const addFrame = () => {
    frames().splice(draft.frame + 1, 0, structuredClone(frame()));
    draft.frame++;
  };
  const removeFrame = () => {
    frames().splice(draft.frame, 1);
    draft.frame = Math.min(draft.frame, frames().length - 1);
  };
  const mirror = () => {
    frames()[draft.frame] = mirrorFrame(frame());
  };
  button(frameTools, text('addFrame'), () => edit(addFrame), { disabled: () => frames().length >= MAX_FRAMES });
  button(frameTools, text('removeFrame'), () => edit(removeFrame), { disabled: () => frames().length <= 1 });
  button(frameTools, text('mirror'), () => edit(mirror));
  const play = () => {
    playing = playing ? null : motionDefinition(draft.motion);
    playStart = player.emote.t;
    refresh();
  };
  button(frameTools, text('play'), play, { pressed: () => Boolean(playing) });
  body.append(frameTools);
  const timing = el('div', 'side-dialog-row');
  slider(timing, {
    label: text('step'),
    min: STEP_RANGE[0],
    max: STEP_RANGE[1],
    step: 0.1,
    value: () => draft.motion.step,
    format: (value) => text('seconds', { value: value.toFixed(1) }),
    onInput: (value) =>
      edit(() => {
        draft.motion.step = value;
      })
  });
  slider(timing, {
    label: text('repeat'),
    min: 1,
    max: MAX_REPEAT,
    value: () => draft.motion.repeat,
    format: () => text('total', { value: motionDuration(draft.motion).toFixed(1) }),
    onInput: (value) =>
      edit(() => {
        draft.motion.repeat = value;
      })
  });
  body.append(timing);
  const resetAll = () => {
    draft.motion.frames = [{}];
    draft.frame = 0;
  };
  button(body, text('resetAll'), () => edit(resetAll), {
    className: 'btn',
    disabled: () => frames().length === 1 && Object.keys(frame()).length === 0
  });

  const handles = createHandles({
    getContext: () => player.poseContext(),
    canvas,
    panel: dialog.element,
    getRotation: rotation,
    onSelect: select,
    onChange: (rotations) => edit(() => setRotations(rotations))
  });
  body.prepend(handles.element);
  refresh();

  if (!openBesideAvatar({ dialog, title: text('title'), body, view: player.view, rotate })) return false;
  // 全身が、この画面に隠れない範囲に収まるように写す
  const frameBody = () => {
    const r = dialog.element.getBoundingClientRect();
    const below = r.width > window.innerWidth * 0.7;
    player.view.setBodyFrame(below ? { bottom: window.innerHeight - r.top } : { right: window.innerWidth - r.left });
  };
  frameBody();
  window.addEventListener('resize', frameBody);
  player.playEmote(PREVIEW_ID, preview);
  const off = hooks.on('player:render', (camera) => {
    const { def, blend } = player.emote;
    handles.update(camera, { selected: draft.joint, editable: !playing && def === preview && blend >= 1 });
  });
  dialog.onDialogClose(() => {
    off();
    window.removeEventListener('resize', frameBody);
    player.view.setBodyFrame(null);
    if (player.emote.def === preview) stopEmote(player.emote);
  });
  return true;
}
