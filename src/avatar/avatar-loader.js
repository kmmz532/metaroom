// アバターの読み込み（VRM / GLB / FBX / MMD / ZIP / UnityPackage）と、表示中のアバターの状態。
// 画面の部品（ボタンなど）は持たず、状態が変わると onChange で知らせる。
//
//   createAvatarLoader({ scene, camera, renderer, parent, t, showToast, debugLog, debug, session, fflate, defaultModels, choiceKey, customValue, onCustomize, onChange })
//     parent: アバターを入れる Object3D（プレイヤー）
//     session: { dbName, cookieName } を渡すと、読み込んだアバターを保管し、restore() で復元できる
//     defaultModels: 標準アバターに使うモデル [{ id, name, url, height }]（name は省略可）。先頭を初期値とする。読み込むまでと失敗したときは、箱を組み合わせたアバター（レガシーアバター）を表示する
//     choiceKey: 選んだ標準アバター（モデルの id。レガシーアバターは 'legacy'）を保存するキー（prefs.js）
//     customValue(id)・onCustomize(id, value): 標準のモデルを表示するときのカスタマイズの設定を返す・設定が変わったときに呼ぶ
//     onChange(state): 表示するアバターが変わったとき。state は { name, isDefault, hasClothVariants }
//
// 戻り値の root・vrm・bones などは、表示中のアバターの状態を返すゲッター
import * as THREE from 'three';
import { compileSample, shaderSamples } from '../shader-readiness.js';
import { settlePrograms } from '../shader-warmup.js';
import { avatarContext } from '@metaroom/avatar/avatar-context.js';
import { setupNaturalPoseAndBones } from '@metaroom/avatar/avatar-bones.js';
import {
  AVATAR_HEIGHT,
  buildTexturePool,
  collectAvatarParts,
  createDefaultAvatar,
  logAvatarMeshes,
  prepareAvatarMeshes,
  recordHipHeight
} from '@metaroom/avatar/avatar-convert.js';
import { collectExpressions } from '@metaroom/avatar/avatar-expression-state.js';
import './face-effects.js';
import { extractAvatarFiles } from '@metaroom/avatar/avatar-files.js';
import {
  applyBlendShapeDefaults,
  pruneMorphTargets
} from '@metaroom/avatar/avatar-mesh.js';
import { captureSharedRestPose } from '@metaroom/avatar/avatar-shared-rig.js';
import { annotateSharedGaze } from './shared-gaze.js';
import { stabilizeVrmSprings } from '@metaroom/avatar/avatar-springs.js';
import { createOverheadAnchor } from './overhead-anchor.js';
import {
  createAvatarTextures,
  materialsOf,
  waitForTextures
} from '@metaroom/avatar/avatar-textures.js';
import { useFloatJoints } from '@metaroom/avatar/avatar-joints.js';
import { carriedFrom, carryLater, carryValue } from '../carry.js';
import { loadPref, savePref } from '../prefs.js';
import { clampAvatarHeightScale, scaledAvatarHeight } from './avatar-height.js';
import { createLoadingPanel, createStopwatch, nextFrame } from '../ui/loading-panel.js';
import { bindFileInputs } from '../ui/file-drop.js';
import { createAvatarSession } from './avatar-session.js';
import { createDefaultAvatars, fitAvatar } from './default-avatars.js';
import { parseAvatarModel } from './avatar-model-parser.js';
import { prepareAvatarFiles } from './avatar-file-preparation.js';
import { VRMUtils } from '@pixiv/three-vrm';

const COMPILE_OBJECTS = 2; // 1フレームでシェーダーを作り始める物の数

// 選べるファイルの種類（input の accept に使う）
export const AVATAR_FILE_ACCEPT =
  '.vrm,.glb,.gltf,.fbx,.pmx,.pmd,.zip,.unitypackage,.png,.jpg,.jpeg,.tga,.bmp,.webp,.mat,.meta,.prefab,.anim,.bin,.sph,.spa';

const hex = (buffer) => Array.from(new Uint8Array(buffer), (v) => v.toString(16).padStart(2, '0')).join('');

// 引き継いだアバターの URL は、出発したワールドと同じオリジンのものだけを使う
function isCarriedUrl(url) {
  try {
    return typeof url === 'string' && new URL(url).origin === carriedFrom();
  } catch {
    return false;
  }
}

// 受け取ったファイル一覧を確かめる。形が違えば null
export function validEntries(entries) {
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 4096) return null;
  const valid = entries.every(
    (e) =>
      e &&
      typeof e.path === 'string' &&
      typeof e.name === 'string' &&
      typeof e.guid === 'string' &&
      typeof Blob !== 'undefined' &&
      e.blob instanceof Blob
  );
  return valid ? entries.map(({ path, name, guid, blob }) => ({ path, name, guid, blob })) : null;
}

export function createAvatarLoader({
  scene,
  camera,
  renderer,
  parent,
  t = (key) => key,
  showToast = () => {},
  debugLog = () => {},
  debug = false,
  session = null,
  fflate,
  defaultModels = [],
  choiceKey = 'default-avatar',
  heightScaleKey = 'avatar-height-scale',
  customValue = () => null,
  onCustomize = () => {},
  appearance = () => null,
  onChange = () => {},
  // 部屋が組み上がるまで待つ。途中で準備すると、光源が増えるたびにシェーダーを作り直す
  settled = async () => {},
  // 読み込んだモデルのシェーダーを、表示する前に作り始める。objects は今回の対象、root は最初の回だけ渡すモデルの全体。{ dispose } を返すと、表示の少し後に呼ぶ
  compile = (objects) => {
    for (const object of objects) compileSample(renderer, scene, camera, object);
  }
}) {
  avatarContext.debugLog = debugLog;
  avatarContext.showToast = showToast;

  const state = {
    root: null,
    vrm: null,
    bones: null,
    browOverlays: [],
    height: AVATAR_HEIGHT,
    heightScale: clampAvatarHeightScale(loadPref(heightScaleKey, 1, (value) => Number.isFinite(value))),
    baseHeight: AVATAR_HEIGHT,
    baseHipY: null,
    baseScale: new THREE.Vector3(1, 1, 1),
    defaultParts: null,
    customizer: null,
    name: ''
  };
  let parts = [];
  let pendingPartSettings = null;
  let texturePool = [];
  let clothVariantIndex = 0;
  let clothTargets = [];
  let pendingBlendShapeDefaults = null;
  let mountCount = 0; // 表示に成功したアバターの数（保管の判定に使う）
  let loading = false;
  let loadingDefault = false;
  let disposed = false;
  const prepareControllers = new Set();
  let defaultRoot = null; // 標準のモデルを表示しているときの root
  // 使う標準アバター（モデルの id、または legacy）。分からない値は、先頭のモデルにする
  const validChoice = (id) =>
    defaultModels.length > 0 && (id === 'legacy' || defaultModels.some((m) => m.id === id))
      ? id
      : (defaultModels[0]?.id ?? 'legacy');
  const savedChoice = loadPref(choiceKey, '');
  let selected = validChoice(savedChoice);
  const select = (id) => {
    selected = validChoice(id);
    chosen = true;
    if (defaultModels.length > 0) savePref(choiceKey, selected);
  };
  const isDefaultChoice = (id) => defaultModels.length > 0 && validChoice(id) === id;
  let chosen = isDefaultChoice(savedChoice); // 使う標準アバターを、これまでに選んだか
  let shownId = null; // 表示中の標準のモデルの id（読み込みを待つ間は、選んだ id と異なる）
  let tellNeedsChoice;
  const needsChoice = new Promise((resolve) => { tellNeedsChoice = resolve; });
  // ほかのワールドから引き継いだ標準アバター。同じ id のモデルがあればそれを選び、
  // なければ出発したワールドのファイルを取得する（そのサーバーが CORS を許可している場合）
  const carried = carryValue('avatar', () => {
    if (choice() === 'custom') return undefined;
    const model = defaultModel();
    return model
      ? { id: model.id, name: model.name, url: new URL(model.url, window.location.href).href }
      : { id: selected };
  });
  // 新しいタブで開いたときは、ファイルから読み込んだアバターも元のタブから受け取る
  const carriedFiles = carryLater('avatar-files', () => {
    if (choice() !== 'custom') return undefined;
    const entries = sources.get(state.root)?.entries;
    return entries ? { entries: entries.map(({ path, name, guid, blob }) => ({ path, name, guid, blob })), parts: serializeParts() } : undefined;
  });
  let received = carried !== undefined; // ほかのワールドから、アバターの指定を受け取ったか（読み込めなかったときも含む）
  const carriedChoice = typeof carried?.id === 'string' && isDefaultChoice(carried.id);
  const carriedUrl = !carriedChoice && isCarriedUrl(carried?.url) ? carried.url : null;
  if (carriedChoice) select(carried.id);
  const defaultModel = () => defaultModels.find((m) => m.id === selected) ?? null;
  const defaultName = () =>
    defaultModels.length > 0 && !defaultModel()
      ? t('metaroom.avatar.legacy')
      : (defaultModel()?.name ?? modelLabel(selected));
  // 名前のない標準のモデルは、id で区別する
  const modelLabel = (id) => t('metaroom.avatar.default', { id: defaultModels.length > 1 ? id : '' }).trim();
  // 表示中のアバター: custom（読み込んだもの）・legacy・標準のモデルの id
  const choice = () => (sources.has(state.root) && state.root !== defaultRoot ? 'custom' : selected);
  const sources = new WeakMap();
  let appearanceTarget = null;
  // 設定の保存先。次のアバターを読み込む間は、選んだ id（selected）が表示中のアバターと異なる
  let customId = '';
  // 表示中の標準のモデルが対応していなければ null
  const currentCustomization = () => (state.customizer && state.root === defaultRoot ? customization : null);
  const customization = {
    get definition() {
      return state.customizer.definition;
    },
    get value() {
      return state.customizer.value;
    },
    get sourceFiles() {
      return sources.get(state.root)?.entries ?? [];
    },
    set(value) {
      const done = state.customizer.set(value);
      onCustomize(customId, state.customizer.value);
      return done;
    }
  };

  const textures = createAvatarTextures({
    anisotropy: () => renderer.capabilities.getMaxAnisotropy(),
    onError: (url) => debugLog('textureError', { url: url.slice(0, 60) })
  });
  const defaultAvatars = createDefaultAvatars({
    models: defaultModels,
    appearance,
    prepare: () => ({ textures, anisotropy: renderer.capabilities.getMaxAnisotropy() })
  });
  const avatarSession = session ? createAvatarSession(session) : null;
  const serializeParts = () => parts.map(({ key, target }) => ({ key, visible: target.visible }));
  const stopwatch = (label) => createStopwatch(label, (data) => debugLog('timing', data));
  const stages = ['extract', 'images', 'parse', 'setup', 'upload'];
  const loadingUI = createLoadingPanel({
    stages: { extract: [0, 0.3], images: [0.3, 0.6], parse: [0.6, 0.8], setup: [0.8, 0.9], upload: [0.9, 1] },
    names: Object.fromEntries(stages.map((s) => [s, t(`metaroom.avatar.stage.${s}`)])),
    log: (data) => debugLog('timing', data)
  });

  const notify = () =>
    onChange({
      name: state.name,
      isDefault: choice() !== 'custom',
      hasClothVariants: !state.vrm && clothTargets.length > 0
    });

  function applyHeightScale(root = state.root) {
    if (!root) return;
    root.scale.copy(state.baseScale).multiplyScalar(state.heightScale);
    root.updateMatrixWorld(true);
    state.vrm?.springBoneManager?.reset?.();
    state.height = scaledAvatarHeight(state.baseHeight, state.heightScale);
    if (state.bones && Number.isFinite(state.baseHipY)) state.bones.hipY = state.baseHipY * state.heightScale;
    state.overhead = createOverheadAnchor(root, state.bones, state.height);
  }

  function setHeightScale(value) {
    const next = clampAvatarHeightScale(value, state.heightScale);
    if (next === state.heightScale) return state.height;
    state.heightScale = next;
    savePref(heightScaleKey, next);
    applyHeightScale();
    return state.height;
  }

  function showDefault() {
    const { root, parts: defaultParts } = createDefaultAvatar();
    state.defaultParts = defaultParts;
    state.root = root;
    state.baseHeight = AVATAR_HEIGHT;
    state.baseHipY = null;
    state.baseScale.copy(root.scale);
    state.name = defaultName();
    applyHeightScale(root);
    parent.add(root);
  }

  function clear() {
    collectExpressions(null, null);
    state.customizer?.dispose();
    state.customizer = null;
    appearanceTarget = null;
    if (state.vrm) {
      VRMUtils.deepDispose(state.vrm.scene);
      state.vrm = null;
    }
    if (state.root) {
      parent.remove(state.root);
      // 前のアバターのジオメトリ・マテリアル・テクスチャを GPU から解放する
      state.root.traverse((obj) => {
        obj.geometry?.dispose();
        for (const m of materialsOf(obj)) {
          for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
          m.dispose();
        }
      });
      state.root = null;
    }
    // 前のアバターの Blob URL だけを解放する（読み込み中の新しいアバター分は残す）
    textures.release();
    state.bones = null;
    state.overhead = null;
    state.baseHeight = AVATAR_HEIGHT;
    state.baseHipY = null;
    state.baseScale.set(1, 1, 1);
    state.browOverlays = [];
    parts = [];
    texturePool = [];
    clothTargets = [];
    clothVariantIndex = 0;
  }

  // 素材が使うテクスチャ。VRM の素材（MToon）など、シェーダーに直接渡す分も含める
  const texturesOf = (material) =>
    [...Object.values(material), ...Object.values(material.uniforms ?? {}).map((uniform) => uniform?.value)].filter(
      (value) => value?.isTexture && value.image
    );

  // 隠れたタブでは描画のフレームが来ないため、一定の時間でも先へ進む
  const nextStep = (signal = null) => new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, 250);
    nextFrame().then(finish, finish);
    if (signal?.aborted) finish();
    else signal?.addEventListener('abort', finish, { once: true });
  });

  // シーンに入れた root を見えない状態にし、シェーダーのコンパイルとテクスチャ転送を済ませて、表示した瞬間の引っかかりを防ぐ。
  // 見えるようにするのは呼び出し側が行う。参加者のアバターにも使う
  async function prepare(root, lap = () => {}) {
    if (disposed) return false;
    const controller = new AbortController();
    prepareControllers.add(controller);
    const { signal } = controller;
    const temporaries = [];
    root.visible = false;
    useFloatJoints(root);
    try {
      await settled();
      if (disposed || signal.aborted) return false;
      // 待つ間に部屋を移るとライトの数が変わり、別のシェーダーが要る。増えなくなるまで繰り返す
      for (let i = 0; i < 3; i++) {
        const known = new Set(renderer.info.programs);
        // まとめて作り始めると描画が止まるため、少しずつフレームを空けて頼む
        const samples = shaderSamples(root, () => false);
        for (let at = 0; at < samples.length; at += COMPILE_OBJECTS) {
          temporaries.push(compile(samples.slice(at, at + COMPILE_OBJECTS), at === 0 ? root : null));
          await nextStep(signal);
          if (disposed || signal.aborted) return false;
        }
        const added = renderer.info.programs.filter((program) => !known.has(program));
        if (!added.length) break;
        await settlePrograms(renderer, added, () => nextStep(signal), 8000, signal);
        if (disposed || signal.aborted) return false;
      }
      if (disposed) return false;
      lap('シェーダーのコンパイル');
      // まとめて送ると描画が止まるため、1枚ずつフレームを空けて送る
      const uploads = new Set();
      root.traverse((obj) => {
        for (const m of materialsOf(obj)) for (const v of texturesOf(m)) uploads.add(v);
      });
      for (const texture of uploads) {
        if (disposed) return false;
        renderer.initTexture(texture);
        await nextStep(signal);
        if (disposed || signal.aborted) return false;
      }
      lap('テクスチャの GPU 転送');
    } finally {
      prepareControllers.delete(controller);
      // 表示した後に影を描くまで、影のシェーダーを残す
      if (disposed || signal.aborted) {
        for (const temporary of temporaries) temporary?.dispose?.();
      } else {
        setTimeout(() => {
          for (const temporary of temporaries) temporary?.dispose?.();
        }, 5000);
      }
    }
  }

  async function preupload(wrapper, sw) {
    if (disposed) return false;
    try {
      await waitForTextures(wrapper);
      if (disposed) return false;
      sw.lap('テクスチャのデコード待ち');
      parent.add(wrapper);
      await prepare(wrapper, (name) => sw.lap(name));
    } catch (e) {
      if (!disposed) console.warn(e);
    }
    if (disposed) {
      parent.remove(wrapper);
      return false;
    }
    wrapper.visible = true;
    return true;
  }

  async function mount(
    model,
    fileName,
    { imageEntries = [], vrm = null, unityMaterials, meshMaterials, texturesSettled, parser }
  ) {
    if (disposed) return false;
    const sw = stopwatch('表示の準備');
    loadingUI.set('setup', 0, fileName);
    await nextFrame();
    if (disposed) return false;
    // モデル内のテクスチャ参照が読み込まれるのを待つ（最大1.5秒）。失敗した参照も完了として扱う
    const timeout = new Promise((resolve) => setTimeout(resolve, 1500));
    await Promise.race([texturesSettled ? texturesSettled() : waitForTextures(model), timeout]);
    if (disposed) return false;
    sw.lap('モデル内のテクスチャの読み込み待ち');
    // VRM は表情をモーフで動かすため対象外
    if (!vrm) {
      // Unity の既定値を先に反映し、重みが入ったシェイプキーを残す
      if (pendingBlendShapeDefaults) applyBlendShapeDefaults(model, pendingBlendShapeDefaults);
      debugLog('morphPruned', { removed: pruneMorphTargets(model) });
    }
    pendingBlendShapeDefaults = null;
    clear();
    state.vrm = vrm;
    texturePool = buildTexturePool(imageEntries);

    const wrapper = new THREE.Group();
    wrapper.add(model);
    try {
      await show(wrapper, model, fileName, { imageEntries, vrm, unityMaterials, meshMaterials, parser, sw });
      if (disposed) {
        parent.remove(wrapper);
        textures.release();
        return false;
      }
    } catch (error) {
      if (disposed) {
        parent.remove(wrapper);
        textures.release();
        return false;
      }
      // 前のアバターは片付けているため、標準アバターを表示する
      parent.remove(wrapper);
      state.root = wrapper;
      clear();
      showDefault();
      notify();
      throw error;
    }
    mountCount++;
    if (!loadingDefault) showToast(t('metaroom.avatar.loaded', { name: fileName }));
    sw.end();
    return true;
  }

  // 読み込んだモデル（wrapper の子の model）の材質・ボーン・大きさを整えて表示する
  async function show(wrapper, model, fileName, options) {
    const { imageEntries, vrm, unityMaterials, meshMaterials, parser, sw } = options;
    const browQueue = prepareAvatarMeshes(model, {
      imageEntries,
      vrmInstance: vrm,
      unityMatTexGuidMap: unityMaterials,
      meshMaterials,
      texturePool,
      textures,
      anisotropy: renderer.capabilities.getMaxAnisotropy(),
      debug,
      clothTargets
    });
    if (debug) logAvatarMeshes(model);
    for (const { source, overlay } of browQueue) source.parent.add(overlay);
    state.browOverlays = browQueue.map((q) => q.overlay);
    debugLog('browOverlay', { meshes: state.browOverlays.map((o) => o.name) });
    if (disposed) return false;
    if (parser) {
      appearanceTarget = { parser, model };
      await attachAppearance(loadingDefault);
      if (!loadingDefault) appearanceTarget = null;
      if (disposed) return false;
    }
    // VRM でない場合は自然な A ポーズを適用する
    state.bones = setupNaturalPoseAndBones(model, vrm);
    const height = (loadingDefault && defaultModel()?.height) || AVATAR_HEIGHT;
    fitAvatar(wrapper, model, height);
    recordHipHeight(state.bones);
    state.baseHeight = height;
    state.baseHipY = state.bones?.hipY ?? height * 0.5;
    state.baseScale.copy(wrapper.scale);
    applyHeightScale(wrapper);
    // 描画の準備を待つ間も揺れものが動くため、共有に使う初期姿勢は、待つ前に記録する。
    // 後で記録すると、揺れて乱れた髪の形が、ほかの参加者の画面で基準になる
    captureSharedRestPose(wrapper);
    stabilizeVrmSprings(vrm);
    sw.lap('材質・ボーン・大きさ');

    loadingUI.set('upload', 0, fileName);
    await nextFrame();
    if (disposed) return false;
    await preupload(wrapper, sw);
    if (disposed) return false;
    loadingUI.set('upload', 1, fileName);

    state.root = wrapper;
    parent.add(wrapper);
    collectExpressions(wrapper, vrm, fileName);
    parts = state.customizer && loadingDefault ? [] : collectAvatarParts(model, pendingPartSettings);
    pendingPartSettings = null;
    state.height = scaledAvatarHeight(height, state.heightScale);
    state.name = loadingDefault ? defaultName() : fileName;
    debugLog('loaded', {
      file: fileName,
      texturePool: texturePool.map((im) => im.name),
      clothTargets: clothTargets.map((c) => ({ material: c.mat.name, variants: c.variants.map((v) => v.name) }))
    });
  }

  function attachAppearance(isDefault) {
    if (!appearanceTarget || state.customizer) return;
    const { parser, model } = appearanceTarget;
    state.customizer = appearance()?.create(parser, model) ?? null;
    if (!state.customizer || !isDefault) return;
    customId = selected;
    parts = [];
    return state.customizer.set(customValue(customId));
  }

  // 展開済みのファイル一覧からアバターを組み立てる（保管したアバターの復元でも使う）
  async function loadEntries(fileEntries, restoring = false) {
    if (disposed) return false;
    // ここから作る URL は新しいアバター用。前のアバター分は表示を差し替えた後に解放する
    textures.retire();
    const mountBefore = mountCount;
    const sw = stopwatch('読み込み');
    const prepared = await prepareAvatarFiles(fileEntries, { textures, loadingUI, t, sw, debugLog });
    if (disposed) {
      textures.release();
      return false;
    }
    if (!prepared) { showToast(t('metaroom.avatar.noModel')); return; }
    const { target, manager, urlByName, unityModel, blendShapeDefaults, common } = prepared;
    pendingBlendShapeDefaults = blendShapeDefaults;

    try {
      const { model, ...metadata } = await parseAvatarModel({target, manager, urlByName, textures, unityModel, blendShapeDefaults: pendingBlendShapeDefaults, loadingUI, nextFrame});
      if (disposed) {
        textures.release();
        return false;
      }
      await mount(model, target.name, { ...common, ...metadata });
      if (disposed) {
        textures.release();
        return false;
      }
    } catch (err) {
      console.error(err);
      showToast(t('metaroom.avatar.error'));
    }
    sw.end();
    if (mountCount === mountBefore) return;
    sources.set(state.root, { entries: fileEntries });
    defaultRoot = loadingDefault ? state.root : null;
    shownId = loadingDefault ? selected : null;
    notify();
    // 表示できたアバターだけを保管する（復元時は保管済みのため不要）
    if (!restoring) avatarSession?.save(fileEntries, serializeParts()).catch((e) => console.warn(e));
  }

  // ファイルの選択画面を開き、選んだファイルを読み込む（クリックなどの操作の中で呼ぶ）
  let picker = null;
  function pickFiles() {
    if (disposed) return;
    if (!picker) {
      picker = document.createElement('input');
      picker.type = 'file';
      picker.multiple = true;
      picker.accept = AVATAR_FILE_ACCEPT;
      bindFileInputs([picker], loadFiles);
    }
    picker.click();
  }

  // 選択・ドロップされたファイルから読み込む
  async function loadFiles(fileList) {
    if (disposed) return;
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    if (loading) {
      showToast(t('metaroom.avatar.busy'));
      return;
    }
    loading = true;
    loadingUI.show();
    loadingUI.set('extract', 0, t('metaroom.avatar.files', { count: files.length }));
    await nextFrame();
    if (disposed) return;
    try {
      const entries = await extractAvatarFiles(files, {
        fflate,
        onProgress: (ratio, text) => { if (!disposed) loadingUI.set('extract', ratio, text); }
      });
      if (disposed) return;
      await loadEntries(entries);
    } catch (error) {
      console.error('Avatar archive extraction failed', error);
      showToast(t('metaroom.avatar.failed', { reason: String(error?.message || error) }));
    } finally {
      loading = false;
      loadingUI.hide();
    }
  }

  // 標準のモデルを読み込んで表示する
  async function loadDefault() {
    if (disposed) return;
    const model = defaultModel();
    if (!model || loading) return;
    loading = loadingDefault = true;
    try {
      const response = await fetch(model.url);
      if (disposed) return;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      if (disposed) return;
      const name = 'default.vrm';
      await loadEntries([{ path: name, name, guid: '', blob }], true);
    } catch (e) {
      console.warn('標準アバターの読み込みに失敗しました', e);
    } finally {
      loading = loadingDefault = false;
      loadingUI.hide();
    }
  }

  // 引き継いだ標準アバターのファイルを読み込む。表示できたら true
  async function loadCarried() {
    if (disposed || !carriedUrl || loading) return false;
    loading = true;
    loadingUI.show();
    loadingUI.set('extract', 0, '');
    let blob;
    try {
      const response = await fetch(carriedUrl, { credentials: 'omit' });
      if (disposed) return false;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      blob = await response.blob();
      if (disposed) return false;
    } catch (e) {
      console.warn('引き継いだアバターの取得に失敗しました', e);
      loadingUI.hide();
      return false;
    } finally {
      loading = false;
    }
    const name = String(carried.name || carried.id || 'avatar').replace(/[\\/:*?"<>|]/g, '_');
    await loadFiles([new File([blob], `${name}.vrm`)]);
    return sources.has(state.root);
  }

  // 保管したアバターを復元する。なければ標準のモデルを表示する（レガシーアバターを選んでいるときを除く）
  let restoreStarted = false;
  async function restore() {
    if (disposed || restoreStarted) return;
    restoreStarted = true;
    if (await loadCarriedFiles() || disposed) return;
    if (carriedChoice) avatarSession?.clear();
    else if (!(await loadCarried()) && !disposed) await restoreSession();
    const restored = disposed || sources.has(state.root);
    tellNeedsChoice(!restored && !chosen && !received && defaultModels.length > 0);
    if (restored) return;
    if (defaultModel()) await loadDefault();
    else notify();
  }
  // 元のタブから受け取ったファイルのアバターを読み込む。表示できたら true
  async function loadCarriedFiles() {
    if (disposed) return false;
    const value = await carriedFiles;
    if (value !== undefined) received = true;
    if (disposed) return false;
    const entries = validEntries(value?.entries);
    if (!entries || loading) return false;
    pendingPartSettings = Array.isArray(value.parts) ? value.parts : [];
    loading = true;
    loadingUI.show();
    loadingUI.set('images', 0, t('metaroom.avatar.restoring'));
    await nextFrame();
    if (disposed) return false;
    try {
      await loadEntries(entries);
    } catch (e) {
      console.warn('引き継いだアバターの読み込みに失敗しました', e);
    } finally {
      pendingPartSettings = null;
      loading = false;
      loadingUI.hide();
    }
    return sources.has(state.root) && state.root !== defaultRoot;
  }
  async function restoreSession() {
    if (disposed || !avatarSession) return;
    try {
      const saved = await avatarSession.load();
      if (disposed || !saved || loading) return;
      pendingPartSettings = saved.parts;
      loading = true;
      loadingUI.show();
      loadingUI.set('images', 0, t('metaroom.avatar.restoring'));
      await nextFrame();
      if (disposed) return;
      try {
        await loadEntries(saved.entries, true);
      } finally {
        pendingPartSettings = null;
        loading = false;
        loadingUI.hide();
      }
    } catch (e) {
      console.warn('アバターの復元に失敗しました', e);
    }
  }

  // 標準アバターに切り替える。id は標準のモデルの id、または legacy。省略すると、最後に選んだ標準アバターに戻す
  function reset(id = selected) {
    if (disposed) return false;
    if (loading) {
      showToast(t('metaroom.avatar.busy'));
      return false;
    }
    select(id);
    textures.retire();
    clear();
    showDefault();
    avatarSession?.clear();
    notify();
    showToast(t('metaroom.avatar.reset', { name: defaultName() }));
    loadDefault();
    return true;
  }

  // 標準アバターを選ぶ。reset と異なり、次のモデルが揃うまで今のアバターを表示し、読み込み中に呼ばれた場合は最後に選んだものへ替える。
  // 表示まで終わると、選んだアバターになったかを返す
  let wanted = null;
  let choosing = null;
  function choose(id) {
    if (disposed || !isDefaultChoice(id)) return Promise.resolve(false);
    wanted = id;
    choosing ??= applyWanted().finally(() => { choosing = null; });
    return choosing.then(() => !disposed && choice() === id && (id === 'legacy' || shownId === id));
  }
  async function applyWanted() {
    while (!disposed && wanted !== null) {
      if (loading) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        continue;
      }
      const id = wanted;
      wanted = null;
      const shown = state.root === defaultRoot ? shownId : sources.has(state.root) ? 'custom' : 'legacy';
      select(id);
      if (shown === id) continue;
      avatarSession?.clear();
      const before = mountCount;
      if (defaultModel()) await loadDefault();
      // レガシーアバターを選んだときと、読み込めなかったとき
      if (disposed || mountCount !== before || shown === 'legacy') continue;
      textures.retire();
      clear();
      showDefault();
      notify();
    }
  }

  // 衣装テクスチャを、材質ごとのカラーバリエーションの中で順に切り替える
  function cycleClothTexture() {
    if (clothTargets.length === 0) return;
    clothVariantIndex++;
    const names = new Set();
    for (const target of clothTargets) {
      target.index = (target.index + 1) % target.variants.length;
      const entry = target.variants[target.index];
      target.mat.map = textures.get(entry.dataUrl);
      target.mat.needsUpdate = true;
      names.add(entry.name);
    }
    showToast(t('metaroom.avatar.clothChanged', { names: [...names].join(', ') }));
  }

  // カスタマイズに対応した標準のモデルでは、定義の部位をパーツとする
  function availableParts() {
    const custom = currentCustomization();
    if (!custom) return parts.map(({ target, label }, index) => ({ index, label, visible: target.visible }));
    return custom.definition.toggles.map(({ id, label }, index) => ({
      index,
      label: label ?? t(`metaroom.avatar.part.${id}`),
      visible: !custom.value.hidden.includes(id)
    }));
  }

  function togglePart(index) {
    const custom = currentCustomization();
    if (custom) {
      const { hidden } = custom.value;
      const id = custom.definition.toggles[index]?.id;
      custom.set({ ...custom.value, hidden: hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id] });
      return;
    }
    const part = parts[index];
    if (!part) return;
    part.target.visible = !part.target.visible;
    avatarSession?.saveParts(serializeParts()).catch((e) => console.warn(e));
  }

  // 元のファイルと表示状態から作る識別子（同じアバターを送り直さないために使う）
  async function sourceIdentity(root) {
    const source = sources.get(root);
    if (!source) return null;
    source.hash ??= (async () => {
      const rows = [];
      for (const item of source.entries) {
        const digest = await crypto.subtle.digest('SHA-256', await item.blob.arrayBuffer());
        rows.push([item.path || item.name, item.guid || '', hex(digest)]);
      }
      rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
      return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(rows))));
    })();
    const visibility = [];
    // 透け眉は視点に応じて毎フレーム切り替わるため、アバターの違いには含めない
    root.traverse((o) => {
      if (o.isMesh && !o.userData.isBrowOverlay) visibility.push(o.visible ? 1 : 0);
    });
    return `${await source.hash}:${visibility.join('')}:${clothVariantIndex}`;
  }

  showDefault();

  return {
    get root() {
      return state.root;
    },
    get vrm() {
      return state.vrm;
    },
    get bones() {
      return state.bones;
    },
    get browOverlays() {
      return state.browOverlays;
    },
    get height() {
      return state.height;
    },
    get heightScale() {
      return state.heightScale;
    },
    get baseHeight() {
      return state.baseHeight;
    },
    setHeightScale,
    get overhead() {
      return state.overhead;
    },
    get defaultParts() {
      return state.defaultParts;
    },
    get name() {
      return state.name;
    },
    get choice() {
      return choice();
    },
    defaultIds: defaultModels.map((m) => m.id),
    defaultName: (id) => defaultModels.find((m) => m.id === id)?.name ?? modelLabel(id),
    // 表示中の標準のモデルの id（読み込んだアバターとレガシーアバターでは null）
    get modelId() {
      return state.root && state.root === defaultRoot ? shownId : null;
    },
    // 表示中の標準のモデルのカスタマイズ { definition, value, set(value) }。対応していないアバターでは null
    get customization() {
      return currentCustomization();
    },
    refreshAppearance: () => attachAppearance(Boolean(defaultRoot && state.root === defaultRoot)),
    readAppearanceValue: (value) => appearance()?.readValue(value) ?? null,
    // マルチプレイで、ほかの参加者が使用している標準のモデルを用意する
    defaultAvatars,
    isLoading: () => loading,
    loadFiles,
    pickFiles,
    loadEntries,
    restore,
    reset,
    choose,
    // 初めて訪れ、使うアバターをまだ選んでいないか（Promise）。保管・引き継ぎの確認を終えると決まる
    needsChoice,
    cycleClothTexture,
    togglePart,
    hasSource: (root = state.root) => sources.has(root),
    sourceIdentity,
    // マルチプレイの共有で、パーツの表示状態や衣装の切り替え候補を送るために使用する
    partTargets: () => parts.map((part) => part.target),
    hiddenParts: () => parts.flatMap((part, index) => (part.target.visible ? [] : [index])),
    availableParts,
    clothVariantTargets: () =>
      clothTargets.map((c) => ({ mat: c.mat, variants: c.variants.map((v) => v.dataUrl), index: c.index })),
    clothVariantIndices: () => clothTargets.map((c) => c.index),
    // マルチプレイで送るアバターの複製に、表示中のアバターの情報を書き込む
    prepare,
    dispose() {
      if (disposed) return false;
      disposed = true;
      tellNeedsChoice(false);
      loading = loadingDefault = false;
      pendingPartSettings = null;
      pendingBlendShapeDefaults = null;
      for (const controller of prepareControllers) controller.abort();
      prepareControllers.clear();
      picker?.remove();
      loadingUI.dispose?.();
      clear();
      return true;
    },
    annotateShared: (source, target) =>
      annotateSharedGaze(source, target, { root: state.root, vrm: state.vrm, rig: state.bones || state.defaultParts })
  };
}
