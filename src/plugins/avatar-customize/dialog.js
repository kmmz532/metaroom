// 標準アバターのカスタマイズの画面。画面の端に開き、アバターを正面から見ながら変更する。
// 背景のドラッグで視点を回せる。変更はその場で反映・保存する
import * as THREE from 'three';
import { createColorWheel } from './color-wheel.js';
import { hideOccluders } from './occluders.js';
import { completeValue, exportPresets, MAX_PRESET_FILE } from './presets.js';
import { wornZones } from '../../avatar/appearance-model.js';
import { createElement as el } from '../../util.js';
import { openBesideAvatar } from '../../ui/side-dialog.js';

// Three.js の Texture.image は HTMLImageElement だけでなく、
// DataTexture の { data, width, height } や ImageData の場合もある。
// CanvasRenderingContext2D.drawImage が受け付ける型に限定して渡す。
function drawTextureImage(context, image) {
  if (image?.data && ArrayBuffer.isView(image.data) && image.width > 0 && image.height > 0) {
    const pixels = new ImageData(
      new Uint8ClampedArray(image.data.buffer, image.data.byteOffset, image.data.byteLength),
      image.width, image.height);
    context.putImageData(pixels, 0, 0);
    return;
  }
  if (image instanceof ImageData) {
    context.putImageData(image, 0, 0);
    return;
  }
  context.drawImage(image, 0, 0);
}

export function openCustomizeDialog({ dialog, t, avatar, view, rotate, target, hooks, presets }) {
  const customization = avatar.customization;
  if (!customization) return false;
  const { definition } = customization;
  const text = (key, params) => t(`avatarCustomize.${key}`, params);
  const label = (type, item) => item.label ?? text(`${type}.${item.id}`);
  const body = el('div', 'side-dialog');
  const outfit = el('div', 'side-dialog-panel');
  const colors = el('div', 'side-dialog-panel');
  const refreshers = [];
  let selected = definition.zones[0];
  const refresh = () => {
    for (const update of refreshers) update();
  };
  // 開いている間に別のアバターへ変わったときは、何もしない
  function change(edit) {
    if (avatar.customization?.definition !== definition) return;
    const { value } = customization;
    const next = {
      colors: { ...value.colors }, choices: { ...value.choices },
      hidden: [...value.hidden], paint: [...(value.paint ?? [])]
    };
    edit(next);
    customization.set(next);
    refresh();
  }
  // 押した状態を持つボタン
  function addButton(group, content, run, pressed) {
    const button = el('button', '', { type: 'button' });
    button.append(...content);
    button.addEventListener('click', run);
    refreshers.push(() => button.setAttribute('aria-pressed', String(pressed())));
    group.append(button);
    return button;
  }
  function addRow(heading) {
    const row = el('div', 'side-dialog-row');
    const group = el('div', 'side-dialog-choices');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', heading);
    row.append(el('span', '', { textContent: heading }), group);
    outfit.append(row);
    return group;
  }

  for (const choice of definition.choices) {
    const group = addRow(label('choice', choice));
    for (const option of choice.options)
      addButton(
        group,
        [label('option', option)],
        () =>
          change((value) => {
            value.choices[choice.id] = option.id;
            // 「色」では、選んだ服の色から調整できるようにする
            const used = definition.zones.filter(({ nodes }) => nodes?.some((name) => option.nodes?.includes(name)));
            // ほかの服や靴下と共通の色より、この種類の服だけの色を優先する
            const group = choice.options.flatMap(({ nodes = [] }) => nodes);
            const zone = used.find(({ nodes }) => nodes.every((name) => group.includes(name))) ?? used[0];
            if (zone) selected = zone;
          }),
        () => (customization.value.choices[choice.id] ?? choice.value) === option.id
      );
  }
  if (definition.toggles.length > 0) {
    const group = addRow(text('parts'));
    for (const toggle of definition.toggles)
      addButton(
        group,
        [toggle.label ?? t(`metaroom.avatar.part.${toggle.id}`)],
        () =>
          change((value) => {
            const rest = value.hidden.filter((id) => id !== toggle.id);
            value.hidden = rest.length < value.hidden.length ? rest : [...rest, toggle.id];
          }),
        () => !customization.value.hidden.includes(toggle.id)
      );
  }

  // ---- 色 ----
  // 着けている物の色だけを並べる。着けていない物の色は、選んでも見た目が変わらない
  const colorOf = (zone) => customization.value.colors[zone.id] ?? zone.color;
  const wheel = createColorWheel({
    labels: { hue: text('hue'), tone: text('tone'), code: text('code') },
    onInput: (color) =>
      change((value) => {
        value.colors[selected.id] = color;
      })
  });
  const zones = el('div', 'avatar-customize-zones');
  let worn = [];
  let edited = null;
  refreshers.push(() => {
    worn = wornZones(definition, customization.value);
    if (!worn.includes(selected)) selected = worn[0] ?? definition.zones[0];
    if (edited !== selected) wheel.set(colorOf(selected));
    edited = selected;
  });
  for (const zone of definition.zones) {
    const chip = el('span', 'avatar-customize-chip');
    const button = addButton(
      zones,
      [chip, label('zone', zone)],
      () => {
        selected = zone;
        refresh();
      },
      () => zone === selected
    );
    refreshers.push(() => {
      button.hidden = !worn.includes(zone);
      chip.style.background = colorOf(zone);
    });
  }
  function resetButton(key, edit) {
    const button = el('button', 'btn', { type: 'button', textContent: text(key) });
    button.addEventListener('click', () => {
      change(edit);
      wheel.set(colorOf(selected));
    });
    return button;
  }
  const resetColor = resetButton('resetColor', (value) => {
    delete value.colors[selected.id];
  });
  const resetAll = resetButton('resetAll', (value) => {
    Object.assign(value, { colors: {}, choices: {}, hidden: [], paint: [] });
  });
  refreshers.push(() => {
    const { value } = customization;
    resetColor.disabled = !value.colors[selected.id];
    resetAll.disabled =
      Object.keys(value.colors).length + Object.keys(value.choices).length + value.hidden.length === 0;
  });
  wheel.element.append(resetColor);
  colors.append(zones, wheel.element);

  // ---- ペイント ----
  const paintPanel = el('div', 'side-dialog-panel');
  let paintTarget = null; // null は当たった材質すべて
  const paintTargets = el('div', 'side-dialog-choices');
  addButton(paintTargets, [text('paint.all')], () => { paintTarget = null; refresh(); }, () => !paintTarget);
  for (const name of definition.layers.keys())
    addButton(paintTargets, [name], () => { paintTarget = name; refresh(); }, () => paintTarget === name);
  let brushColor = '#ff5577';
  let brushSize = 0.02;
  let erasing = false;
  let picking = false;
  let blendMode = null;
  const paintWheel = createColorWheel({
    labels: { hue: text('hue'), tone: text('tone'), code: text('code') },
    onInput: (color) => { brushColor = color; erasing = false; refresh(); }
  });
  paintWheel.set(brushColor);
  const paintTools = el('div', 'side-dialog-choices');
  addButton(paintTools, [text('paint.brush')], () => { erasing = false; picking = false; refresh(); }, () => !erasing && !picking);
  addButton(paintTools, [text('paint.eraser')], () => { erasing = true; picking = false; refresh(); }, () => erasing);
  addButton(paintTools, [text('paint.eyedropper')], () => { picking = true; erasing = false; refresh(); }, () => picking);
  const paintModes = el('div', 'side-dialog-choices');
  for (const mode of [null, 'multiply', 'screen', 'overlay'])
    addButton(paintModes, [text(`paint.mode.${mode ?? 'normal'}`)],
      () => { blendMode = mode; erasing = false; refresh(); }, () => blendMode === mode && !erasing);
  const sizeInput = el('input', '', { type: 'range', min: '0.002', max: '0.15', step: '0.002' });
  sizeInput.value = String(brushSize);
  sizeInput.setAttribute('aria-label', text('paint.size'));
  const sizePreview = el('span', '', { textContent: '●' });
  const showSize = () => { sizePreview.style.fontSize = `${8 + brushSize * 220}px`; };
  sizeInput.addEventListener('input', () => { brushSize = Number(sizeInput.value); showSize(); });
  showSize();
  const sizeRow = el('div', 'side-dialog-row');
  sizeRow.append(el('span', '', { textContent: text('paint.size') }), sizeInput, sizePreview);
  const clearPaint = el('button', 'btn', { type: 'button', textContent: text('paint.clear') });
  clearPaint.addEventListener('click', () => change((value) => {
    value.paint = paintTarget ? value.paint.filter((stroke) => stroke.material !== paintTarget) : [];
  }));
  const undoPaint = el('button', 'btn', { type: 'button', textContent: text('paint.undo') });
  undoPaint.addEventListener('click', () => change((value) => { value.paint = value.paint.slice(0, -1); }));
  paintPanel.append(el('p', '', { textContent: text('paint.help') }), paintTargets, paintTools, paintModes, sizeRow, paintWheel.element, undoPaint, clearPaint);

  // ---- プリセット ----
  const presetPanel = el('div', 'side-dialog-panel');
  const presetName = el('input', 'avatar-customize-preset-name', {
    type: 'text', maxLength: 40, placeholder: text('preset.name')
  });
  presetName.setAttribute('aria-label', text('preset.name'));
  const presetStatus = el('div');
  presetStatus.setAttribute('role', 'status');
  const presetList = el('div', 'avatar-customize-presets');
  const downloadPresets = (list, name) => {
    const file = new Blob([exportPresets(list)], { type: 'application/json' });
    const link = el('a', '', { href: URL.createObjectURL(file),
      download: `${name.replace(/[\\/:*?"<>|]/g, '_')}.json` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  };
  const downloadAll = el('button', 'btn', { type: 'button', textContent: text('preset.downloadAll') });
  downloadAll.addEventListener('click', () => downloadPresets(presets.list(), text('preset.fileName')));
  const renderPresets = () => {
    presetList.replaceChildren();
    const list = presets?.list() ?? [];
    downloadAll.disabled = !list.length;
    if (!list.length) presetList.append(el('p', '', { textContent: text('preset.empty') }));
    for (const preset of list) {
      const row = el('div', 'avatar-customize-preset');
      const apply = el('button', 'btn', { type: 'button', textContent: preset.name });
      apply.setAttribute('aria-label', text('preset.apply', { name: preset.name }));
      apply.addEventListener('click', () => {
        // 値は複製して渡す（プリセット側と参照を共有しない）。定義にない項目は set 側で落ちる
        change((value) => Object.assign(value,
          { colors: {}, choices: {}, hidden: [], paint: [] },
          JSON.parse(JSON.stringify(preset.value))));
        presetStatus.textContent = text('preset.applied', { name: preset.name });
      });
      const remove = el('button', 'btn', { type: 'button', textContent: text('preset.delete') });
      remove.setAttribute('aria-label', text('preset.deleteName', { name: preset.name }));
      remove.addEventListener('click', () => {
        presets.remove(preset.name);
        presetStatus.textContent = text('preset.deleted', { name: preset.name });
        renderPresets();
      });
      const download = el('button', 'btn', { type: 'button', textContent: text('preset.download') });
      download.setAttribute('aria-label', text('preset.downloadName', { name: preset.name }));
      download.addEventListener('click', () => downloadPresets([preset], preset.name));
      row.append(apply, download, remove);
      presetList.append(row);
    }
  };
  const savePreset = el('button', 'btn', { type: 'button', textContent: text('preset.save') });
  savePreset.addEventListener('click', () => {
    let name = presetName.value.trim();
    // 名前を省いたら、使っていない番号の名前にする
    const used = new Set(presets?.list().map((preset) => preset.name));
    for (let number = 1; !name; number++) {
      const candidate = text('preset.defaultName', { number });
      if (!used.has(candidate)) name = candidate;
    }
    if (!presets?.save(name, completeValue(definition, customization.value))) {
      presetStatus.textContent = text('preset.saveFailed');
      return;
    }
    presetName.value = '';
    presetStatus.textContent = text('preset.saved', { name });
    renderPresets();
  });
  presetName.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') savePreset.click();
  });
  const presetFile = el('input', '', { type: 'file', accept: '.json,application/json', hidden: true });
  const loadFile = el('button', 'btn', { type: 'button', textContent: text('preset.load') });
  loadFile.addEventListener('click', () => presetFile.click());
  presetFile.addEventListener('change', async () => {
    const file = presetFile.files?.[0];
    presetFile.value = '';
    if (!file) return;
    const added = file.size <= MAX_PRESET_FILE ? presets.load(await file.text()) : null;
    presetStatus.textContent = !added ? text('preset.loadFailed')
      : added.length ? text('preset.loaded', { names: added.join(text('preset.separator')) }) : text('preset.full');
    renderPresets();
  });
  const presetFiles = el('div', 'side-dialog-choices');
  presetFiles.append(downloadAll, loadFile, presetFile);
  const presetSaveRow = el('div', 'avatar-customize-preset');
  presetSaveRow.append(presetName, savePreset);
  presetPanel.append(el('p', '', { textContent: text('preset.help') }), presetSaveRow, presetStatus, presetList, presetFiles);
  renderPresets();

  // ---- 「服装」と「色」の切り替え ----
  const tabs = el('div', 'side-dialog-tabs');
  let shown = colors;
  for (const [key, panel] of [
    ['tab.colors', colors],
    ['tab.outfit', outfit],
    ['tab.paint', paintPanel],
    ...(presets ? [['tab.preset', presetPanel]] : [])
  ]) {
    addButton(
      tabs,
      [text(key)],
      () => {
        shown = panel;
        refresh();
      },
      () => shown === panel
    );
    refreshers.push(() => {
      panel.hidden = shown !== panel;
    });
  }
  const actions = el('div', 'side-dialog-choices');
  actions.append(resetAll);
  const exportSource = () => customization.sourceFiles?.find(({ name }) => /\.vrm$/i.test(name))?.blob;
  if (exportSource()) {
    const save = el('button', 'btn', { type: 'button', textContent: text('export') });
    const status = el('div');
    status.setAttribute('role', 'status');
    save.addEventListener('click', async () => {
      if (avatar.customization?.definition !== definition) return;
      const source = exportSource();
      if (!source) return;
      const value = customization.value;
      const name = avatar.name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'avatar';
      save.disabled = true;
      status.textContent = text('exportBusy');
      try {
        const { exportCustomizedVrm } = await import('./vrm-export.js');
        const file = await exportCustomizedVrm(await source.arrayBuffer(), value);
        const link = el('a', '', { href: URL.createObjectURL(file), download: `${name}.vrm` });
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 2000);
        status.textContent = '';
      } catch (error) {
        console.warn('VRM export failed', error);
        status.textContent = text('exportFailed');
      } finally {
        save.disabled = false;
      }
    });
    actions.append(save, status);
  }
  body.append(tabs, colors, outfit, paintPanel, presetPanel, actions);
  refresh();

  const raycaster = new THREE.Raycaster();
  let stroke = null;
  let lastPaintChange = 0;
  const paintAt = (event) => {
    if (!view?.camera || !avatar.root) return false;
    const pointer = new THREE.Vector2(
      (event.clientX / window.innerWidth) * 2 - 1,
      -(event.clientY / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(pointer, view.camera);
    const materialName = (entry) => {
      const material = Array.isArray(entry.object.material)
        ? entry.object.material[entry.face?.materialIndex ?? 0] : entry.object.material;
      return (material?.name || '').replace(/ \(Outline\)$/, '');
    };
    // 対象を選んでいるときは、その材質のメッシュだけに当てる（全体の判定は重い）
    if (!paintAt.targets || paintAt.targetFor !== paintTarget) {
      paintAt.targetFor = paintTarget;
      paintAt.targets = [avatar.root];
      if (paintTarget) {
        paintAt.targets = [];
        avatar.root.traverse((object) => {
          if (object.isMesh && [object.material].flat().some((m) =>
              (m?.name || '').replace(/ \(Outline\)$/, '') === paintTarget)) paintAt.targets.push(object);
        });
      }
    }
    const targets = paintAt.targets;
    const hits = raycaster.intersectObjects(targets, true);
    const hit = hits
      .find((entry) => entry.uv && entry.object.visible && definition.layers.has(materialName(entry)) &&
        (!paintTarget || materialName(entry) === paintTarget));
    if (!hit) return false;
    if (picking) {
      const material = Array.isArray(hit.object.material) ? hit.object.material[hit.face?.materialIndex ?? 0] : hit.object.material;
      const image = material?.map?.image;
      if (image?.width) {
        const canvas = document.createElement('canvas');
        canvas.width = image.width; canvas.height = image.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        drawTextureImage(ctx, image);
        const [r, g, b] = ctx.getImageData(
          Math.min(image.width - 1, Math.floor(hit.uv.x * image.width)),
          Math.min(image.height - 1, Math.floor(hit.uv.y * image.height)), 1, 1).data;
        brushColor = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
        paintWheel.set(brushColor);
        picking = false;
        refresh();
      }
      return true;
    }
    const name = materialName(hit);
    const point = [hit.uv.x, hit.uv.y];
    if (!stroke || stroke.material !== name) {
      stroke = { material: name, color: erasing ? null : brushColor, size: brushSize, ...(blendMode && !erasing ? { mode: blendMode } : {}), points: [point] };
      change((value) => { value.paint = [...value.paint, stroke]; });
    } else {
      stroke.points.push(point);
      // 反映は間引く（毎回テクスチャ全体を塗り直すと重い）
      const now = performance.now();
      if (now - lastPaintChange > 120) {
        lastPaintChange = now;
        change((value) => { value.paint = [...value.paint.slice(0, -1), stroke]; });
      }
    }
    return true;
  };
  // ペイントタブでは、背景の1本指は回転ではなくペイントが使う。
  // 回転側（side-dialog）がポインタを所有し、2本目が触れたら cancel して
  // ピンチ拡大に切り替える。window の capture で取り合うと、回転側の
  // setPointerCapture と競合してタッチで塗れなくなる
  let lastPaintAt = null;
  let pendingMove = null;
  let moveScheduled = false;
  const claimPaintPointer = (event) => {
    if (shown !== paintPanel || event.button !== 0) return null;
    const pickingOnly = picking;
    paintAt.targets = null; // 髪型変更などでメッシュが替わっていることがある
    paintAt(event);
    lastPaintAt = { x: event.clientX, y: event.clientY };
    const strokesBefore = customization.value.paint?.length ?? 0;
    return {
      move: (event) => {
        if (pickingOnly || !(event.buttons & 1)) return;
        // フレーム単位にまとめる（moveごとの判定は重い）
        pendingMove = event;
        if (moveScheduled) return;
        moveScheduled = true;
        requestAnimationFrame(() => {
          moveScheduled = false;
          const event = pendingMove;
          pendingMove = null;
          if (!event) return;
          // 細い部位（髪など）でも途切れないよう、画面上で細かく補間する
          if (lastPaintAt) {
            const steps = Math.ceil(Math.hypot(event.clientX - lastPaintAt.x, event.clientY - lastPaintAt.y) / 24);
            for (let step = 1; step < steps; step++)
              paintAt({
                clientX: lastPaintAt.x + (event.clientX - lastPaintAt.x) * step / steps,
                clientY: lastPaintAt.y + (event.clientY - lastPaintAt.y) * step / steps
              });
          }
          paintAt(event);
          lastPaintAt = { x: event.clientX, y: event.clientY };
        });
      },
      up: () => {
        if (stroke) {
          change((value) => { value.paint = [...value.paint.slice(0, -1), stroke]; });
        }
        stroke = null;
        lastPaintAt = null;
      },
      // ピンチに切り替わったときは、この指で引いた分を取り消す
      cancel: () => {
        if (stroke) change((value) => { value.paint = value.paint.slice(0, strokesBefore); });
        stroke = null;
        lastPaintAt = null;
      }
    };
  };
  const title=t('avatarCustomize.title', { name: avatar.name });
  const opened = !view ? dialog.openDialog('avatar-customize',title,body)
    : openBesideAvatar({ dialog, t, title, body, view, rotate, target, claimPointer: claimPaintPointer });
  if (opened && view?.camera) {
    const occluders = hideOccluders({ camera: view.camera, target: () => avatar.root });
    dialog.onDialogClose(() => occluders.dispose());
  }
  // ペイント中は頭がカメラに追従すると塗りにくいので止める（閉じたら戻す）
  if (opened && hooks) {
    const releaseHeadLook = hooks.guard('player:head-look', () => shown !== paintPanel);
    dialog.onDialogClose(() => releaseHeadLook());
  }
  return opened;
}
