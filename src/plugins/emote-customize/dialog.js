// エモートのカスタマイズの画面。アバターに重ねた点のドラッグか、関節ごとのスライダーでポーズを作り、
// 複数のコマを並べて動きにする。できた動きはプリセットとして登録する
import { JOINT_NAMES } from '../../avatar/joint-pose.js';
import { stopEmote } from '../../avatar/pose.js';
import { bindChoices, createPresetEditor } from '../../ui/presets.js';
import { createSlider, openBesideAvatar } from '../../ui/side-dialog.js';
import { createElement as el } from '../../util.js';
import { createHandles } from './handles.js';
import {
  anglesFromValue,
  FINGER_NAMES,
  FINGERS,
  FULL_RANGE,
  isFinger,
  isTrunk,
  isWithinLimits,
  limitFrame,
  limitsOf,
  mirrorFrame,
  sideOf,
  toQuaternion,
  valueFromAngles
} from './joints.js';
import {
  decodeMotion,
  emptyMotion,
  encodeMotion,
  MAX_FRAMES,
  MAX_REPEAT,
  motionDefinition,
  motionDuration,
  STEP_RANGE
} from './motion.js';

// 腰のスライダーの範囲 [左右, 高さ, 前後]（%）
const HIPS_RANGE = [
  [-100, 100],
  [-90, 60],
  [-100, 100]
];
const HIPS_FREE_RANGE = [
  [-150, 150],
  [-150, 100],
  [-150, 150]
];
// 簡単に作れる姿勢の、腰の位置。立つ姿勢は脚も基準に戻す
const STANCES = { stand: null, crouch: [0, -50, -25], sit: [0, -90, 0] };
const LEG_NAMES = JOINT_NAMES.filter((name) => /(Leg|Foot)$/.test(name));

const PREVIEW_ID = 'emote-customize:preview';

// draft: 編集中の内容 { motion, frame, joint, free, id, name }。free: 可動域で制限しない（閉じても残す）
// store: プリセットの保存先（ui/presets.js の createPresetStore。値は encodeMotion の文字列）
export function openEmoteDialog({ dialog, t, hooks, canvas, player, rotate, draft, store, showToast }) {
  const text = (key, params) => t(`emoteCustomize.${key}`, params);
  const body = el('div', 'side-dialog');
  const refreshers = [];
  let playing = null; // 再生中の動きの定義
  let playStart = 0;
  let angles = null; // スライダーで決めた値。丸めの誤差で動かないよう、ほかの変更があるまで保つ
  const refresh = () => {
    for (const update of refreshers) update();
  };
  const frames = () => draft.motion.frames;
  const frame = () => frames()[draft.frame];
  // 腰は、脚の曲げ方で高さが変わるため、表示中のアバターから読み取る
  const currentAngles = () =>
    angles ?? ((draft.joint === 'hips' && handles.readHips()) || anglesFromValue(draft.joint, frame()[draft.joint]));

  function edit(change) {
    playing = null;
    angles = null;
    change();
    refresh();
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
        : Object.fromEntries(
            JOINT_NAMES.filter((name) => frame()[name]).map((name) => [name, toQuaternion(frame()[name])])
          ),
    fingers: (time) => (playing ? playing.fingers((time - playStart) % playing.duration) : frame()),
    offset: (time) =>
      playing ? playing.offset((time - playStart) % playing.duration) : frame().hips?.map((v) => v / 100)
  };

  const handles = createHandles({
    getContext: () => player.poseContext(),
    canvas,
    panel: dialog.element,
    getValue: (name) => frame()[name] ?? [0, 0, 0],
    onSelect: select,
    // ドラッグ中の腰の位置は、次の描画で読み取る
    onChange: (values) =>
      edit(() => {
        // 指の値は、ここで可動域に収める
        Object.assign(frame(), draft.free ? values : limitFrame(values));
      })
  });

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
      edit(() => {
        const motion = value ? decodeMotion(value) : emptyMotion();
        // 可動域を超えて作ったプリセットは、制限を外して開く
        Object.assign(draft, { motion, frame: 0, free: !motion.frames.every(isWithinLimits) });
      }),
    defaultName: (number) => text('defaultName', { number }),
    showToast
  });
  refreshers.push(presetEditor.refresh);
  body.append(presetEditor.element);

  // ---- 姿勢 ----
  const stances = row('stance');
  for (const [name, position] of Object.entries(STANCES))
    button(stances, text(`stance.${name}`), () =>
      edit(() => {
        for (const joint of ['hips', ...LEG_NAMES]) delete frame()[joint];
        if (position) Object.assign(frame(), handles.moveHips(position, draft.free, true));
        draft.joint = 'hips';
      })
    );

  // ---- 関節 ----
  const joints = row('joints', 'emote-customize-joints');
  button(joints, text('joint.hips'), () => select('hips'), { pressed: () => draft.joint === 'hips' });
  for (const joint of JOINT_NAMES)
    button(joints, text(`joint.${joint}`), () => select(joint), { pressed: () => draft.joint === joint });
  for (const side of ['left', 'right']) {
    const group = row(`fingers.${side}`, 'emote-customize-joints');
    for (const finger of FINGERS)
      button(group, text(`finger.${finger}`), () => select(side + finger), {
        pressed: () => draft.joint === side + finger
      });
  }
  const bends = el('div', 'side-dialog-row');
  const lock = button(bends, '', () =>
    edit(() => {
      draft.free = !draft.free;
      if (!draft.free) draft.motion.frames = frames().map(limitFrame);
    })
  );
  lock.className = 'emote-customize-lock';
  refreshers.push(() => {
    lock.replaceChildren(dialog.dialogIcon(draft.free ? 'lock-open' : 'lock'), text(draft.free ? 'free' : 'limited'));
    lock.setAttribute('aria-pressed', String(!draft.free));
  });
  const labels = () => {
    if (draft.joint === 'hips') return ['hipsSide', 'hipsHeight', 'hipsForward'];
    if (isFinger(draft.joint)) return ['fingerRoot', 'fingerTip', 'spread'];
    return [/Lower(Arm|Leg)$/.test(draft.joint) ? 'fold' : 'bend', 'side', 'twist'];
  };
  for (const i of [0, 1, 2]) {
    const item = createSlider({
      label: '',
      min: FULL_RANGE[0],
      max: FULL_RANGE[1],
      value: () => Math.round(currentAngles()[i]),
      format: (value) => `${value}${draft.joint === 'hips' ? '%' : '°'}`,
      onInput: (value) => {
        const next = currentAngles().map((v, k) => (k === i ? value : v));
        edit(() => {
          if (draft.joint === 'hips') Object.assign(frame(), handles.moveHips(next, draft.free));
          else frame()[draft.joint] = valueFromAngles(draft.joint, next);
          angles = next;
        });
      }
    });
    refreshers.push(() => {
      item.setLabel(text(labels()[i]));
      if (draft.joint === 'hips') item.setRange(...(draft.free ? HIPS_FREE_RANGE : HIPS_RANGE)[i]);
      else item.setRange(...(draft.free ? FULL_RANGE : limitsOf(draft.joint)[i]));
      item.refresh();
    });
    bends.append(item.element);
  }
  const tools = el('div', 'side-dialog-choices');
  const copySide = () => Object.assign(frame(), mirrorFrame({ [draft.joint]: frame()[draft.joint] ?? [0, 0, 0] }));
  // 選んでいる指と同じ曲げ方を、同じ手のほかの指にも設定する
  const copyFingers = () => {
    const value = frame()[draft.joint] ?? [0, 0, 0];
    for (const name of FINGER_NAMES) if (sideOf(name) === sideOf(draft.joint)) frame()[name] = [...value];
    if (!draft.free) draft.motion.frames[draft.frame] = limitFrame(frame());
  };
  button(tools, text('copySide'), () => edit(copySide), { disabled: () => isTrunk(draft.joint) });
  const allFingers = button(tools, text('copyFingers'), () => edit(copyFingers));
  refreshers.push(() => {
    allFingers.hidden = !isFinger(draft.joint);
  });
  button(tools, text('resetJoint'), () => edit(() => delete frame()[draft.joint]), {
    disabled: () => !frame()[draft.joint]
  });
  bends.append(tools);
  body.append(bends);

  // ---- コマ ----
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

  body.prepend(handles.element);
  refresh();

  if (!openBesideAvatar({ dialog, t, title: text('title'), body, view: player.view, rotate })) return false;
  player.playEmote(PREVIEW_ID, preview);
  let shownHips = '';
  const off = hooks.on('player:render', (camera) => {
    const { def, blend } = player.emote;
    handles.update(camera, {
      selected: draft.joint,
      editable: !playing && def === preview && blend >= 1,
      free: draft.free
    });
    if (draft.joint === 'hips' && !angles && !playing) {
      const shown = String(handles.readHips()?.map(Math.round));
      if (shown !== shownHips) refresh();
      shownHips = shown;
    }
  }, { active: () => true });
  dialog.onDialogClose(() => {
    off();
    if (player.emote.def === preview) stopEmote(player.emote);
  });
  return true;
}
