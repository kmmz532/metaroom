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
import { settlePrograms } from '../shader-warmup.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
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
import { collectExpressions, isExpressionMorph } from '@metaroom/avatar/avatar-expression-state.js';
import { extractAvatarFiles } from '@metaroom/avatar/avatar-files.js';
import {
  applyBlendShapeDefaults,
  pruneMorphTargets,
  readUnityBlendShapeDefaults
} from '@metaroom/avatar/avatar-mesh.js';
import { captureSharedRestPose } from '@metaroom/avatar/avatar-shared-rig.js';
import { annotateSharedGaze } from './shared-gaze.js';
import { stabilizeVrmSprings } from '@metaroom/avatar/avatar-springs.js';
import { createOverheadAnchor } from './overhead-anchor.js';
import {
  createAvatarTextures,
  guessMimeType,
  materialsOf,
  trackPendingLoads,
  waitForTextures
} from '@metaroom/avatar/avatar-textures.js';
import { hideInactiveObjects, readUnityModelSettings } from '@metaroom/avatar/avatar-unity.js';
import { useFloatJoints } from '@metaroom/avatar/avatar-joints.js';
import { carriedFrom, carryLater, carryValue } from '../carry.js';
import { loadPref, savePref } from '../prefs.js';
import { createLoadingPanel, createStopwatch, nextFrame } from '../ui/loading-panel.js';
import { bindFileInputs } from '../ui/file-drop.js';
import { createCustomizer, readCustomization } from './avatar-customize.js';
import { createAvatarSession } from './avatar-session.js';
import { createDefaultAvatars, fitAvatar } from './default-avatars.js';

// 選べるファイルの種類（input の accept に使う）
export const AVATAR_FILE_ACCEPT =
  '.vrm,.glb,.gltf,.fbx,.pmx,.pmd,.zip,.unitypackage,.png,.jpg,.jpeg,.tga,.bmp,.webp,.mat,.meta,.prefab,.anim';

const hex = (buffer) => Array.from(new Uint8Array(buffer), (v) => v.toString(16).padStart(2, '0')).join('');

// 引き継いだアバターの URL は、出発したワールドと同じオリジンのものだけを使う
function isCarriedUrl(url) {
  try {
    return typeof url === 'string' && new URL(url).origin === carriedFrom();
  } catch {
    return false;
  }
}

// Unity の .mat から、材質名 → { guid（_MainTex）, renderMode, cull, cutoff, color, opacity, zWrite, matGuid（.mat 自体） } を読む
async function readUnityMaterials(fileEntries) {
  const map = new Map();
  for (const mf of fileEntries.filter((item) => item.name.toLowerCase().endsWith('.mat'))) {
    try {
      const txt = await mf.blob.text();
      const nameMatch = txt.match(/m_Name:\s*([^\r\n]+)/);
      const matName = (nameMatch ? nameMatch[1] : mf.name.replace(/\.mat$/i, '')).trim().toLowerCase();
      // 直後の m_Texture 行だけを見る（未設定時に次の項目の GUID を拾わないようにする）
      const texMatch = txt.match(
        /-\s*(?:_MainTex|_BaseMap|_BaseColorMap):\s*\r?\n\s*m_Texture:\s*\{[^}]*guid:\s*([a-f0-9]{32})/i
      );
      // lilToon の .mat には使われない _BaseColor も書かれているため、_Color を優先する
      const readColor = (key) =>
        txt.match(
          new RegExp(
            `-\\s*${key}:\\s*\\{r:\\s*([\\d.eE-]+),\\s*g:\\s*([\\d.eE-]+),\\s*b:\\s*([\\d.eE-]+)(?:,\\s*a:\\s*([\\d.eE-]+))?`
          )
        );
      const colMatch = /-\s*_TransparentMode:/.test(txt)
        ? readColor('_Color')
        : (readColor('_BaseColor') ?? readColor('_Color'));
      if (!texMatch || !matName) continue;
      // 描画モード（lilToon の _TransparentMode、または RenderType / 描画キューから判定）
      const ltMode = txt.match(/-\s*_TransparentMode:\s*(\d+)/);
      const renderType = (txt.match(/RenderType:\s*(\w+)/) || [])[1] || '';
      const queue = Number((txt.match(/m_CustomRenderQueue:\s*(-?\d+)/) || [])[1] || -1);
      let renderMode = null; // 判定材料がなければ null（モデル側の設定に任せる）
      if (ltMode) renderMode = ['opaque', 'cutout', 'transparent'][Number(ltMode[1])] || 'transparent';
      else if (/TransparentCutout/i.test(renderType) || (queue >= 2450 && queue < 3000)) renderMode = 'cutout';
      else if (/Transparent/i.test(renderType) || queue >= 3000) renderMode = 'transparent';
      else if (renderType || queue >= 0) renderMode = 'opaque';
      // 専用シェーダーの .mat では _TransparentMode が0のまま残るため、合成方法（OneMinusSrcAlpha）でも判定する
      // 切り抜きの材質も同じ合成方法を持つことがあり、_AlphaToMask で見分ける
      if (renderMode === 'opaque' && /-\s*_DstBlend:\s*10\b/.test(txt))
        renderMode = /-\s*_AlphaToMask:\s*1\b/.test(txt) ? 'cutout' : 'transparent';
      const num = (re) => {
        const m = txt.match(re);
        return m ? Number(m[1]) : null;
      };
      map.set(matName, {
        renderMode,
        matGuid: (mf.guid || '').toLowerCase(),
        guid: texMatch[1].toLowerCase(),
        cull: num(/-\s*_Cull:\s*(\d+)/),
        cutoff: num(/-\s*_Cutoff:\s*([\d.eE-]+)/),
        zWrite: num(/-\s*_ZWrite:\s*(\d+)/),
        color: colMatch ? [Number(colMatch[1]), Number(colMatch[2]), Number(colMatch[3])] : null,
        opacity: colMatch?.[4] ? Math.min(1, Number(colMatch[4])) : null
      });
    } catch {}
  }
  return map;
}

// モデル本体の優先度（vrm > glb/gltf > pmx/pmd > fbx。同じならファイルの大きい方）
function modelPriority(name) {
  const l = name.toLowerCase();
  if (l.endsWith('.vrm')) return 4;
  if (l.endsWith('.glb') || l.endsWith('.gltf')) return 3;
  if (l.endsWith('.pmx') || l.endsWith('.pmd')) return 2;
  return 1;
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
  customValue = () => null,
  onCustomize = () => {},
  onChange = () => {},
  // 読み込んだモデルのシェーダーを、表示する前に作り始める。{ dispose } を返すと、表示の少し後に呼ぶ
  compile = () => renderer.compile(scene, camera)
}) {
  avatarContext.debugLog = debugLog;
  avatarContext.showToast = showToast;

  const state = {
    root: null,
    vrm: null,
    bones: null,
    browOverlays: [],
    height: AVATAR_HEIGHT,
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
  let defaultRoot = null; // 標準のモデルを表示しているときの root
  // 使う標準アバター（モデルの id、または legacy）。分からない値は、先頭のモデルにする
  const validChoice = (id) =>
    defaultModels.length > 0 && (id === 'legacy' || defaultModels.some((m) => m.id === id))
      ? id
      : (defaultModels[0]?.id ?? 'legacy');
  let selected = validChoice(loadPref(choiceKey, ''));
  const select = (id) => {
    selected = validChoice(id);
    if (defaultModels.length > 0) savePref(choiceKey, selected);
  };
  const isDefaultChoice = (id) => defaultModels.length > 0 && validChoice(id) === id;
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
  let customDefinition = null;
  // 表示中の標準のモデルが対応していなければ null
  const currentCustomization = () => (customDefinition && state.root === defaultRoot ? customization : null);
  const customization = {
    get definition() {
      return customDefinition;
    },
    get value() {
      return state.customizer.value;
    },
    set(value) {
      const done = state.customizer.set(value);
      onCustomize(selected, state.customizer.value);
      return done;
    }
  };

  const textures = createAvatarTextures({
    anisotropy: () => renderer.capabilities.getMaxAnisotropy(),
    onError: (url) => debugLog('textureError', { url: url.slice(0, 60) })
  });
  const defaultAvatars = createDefaultAvatars({
    models: defaultModels,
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

  function showDefault() {
    const { root, parts: defaultParts } = createDefaultAvatar();
    state.defaultParts = defaultParts;
    state.root = root;
    state.height = AVATAR_HEIGHT;
    state.name = defaultName();
    parent.add(root);
  }

  function clear() {
    collectExpressions(null, null);
    state.customizer?.dispose();
    state.customizer = null;
    customDefinition = null;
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
  const nextStep = () => Promise.race([nextFrame(), new Promise((resolve) => setTimeout(resolve, 250))]);

  // シーンに入れた root を見えない状態にし、シェーダーのコンパイルとテクスチャ転送を済ませて、表示した瞬間の引っかかりを防ぐ。
  // 見えるようにするのは呼び出し側が行う。参加者のアバターにも使う
  async function prepare(root, lap = () => {}) {
    root.visible = false;
    useFloatJoints(root);
    const known = new Set(renderer.info.programs);
    const temporary = compile();
    try {
      await settlePrograms(renderer, renderer.info.programs.filter((program) => !known.has(program)), nextStep);
      lap('シェーダーのコンパイル');
      // まとめて送ると描画が止まるため、1枚ずつフレームを空けて送る
      const uploads = new Set();
      root.traverse((obj) => {
        for (const m of materialsOf(obj)) for (const v of texturesOf(m)) uploads.add(v);
      });
      for (const texture of uploads) {
        renderer.initTexture(texture);
        await nextStep();
      }
      lap('テクスチャの GPU 転送');
    } finally {
      // 表示した後に影を描くまで、影のシェーダーを残す
      if (temporary?.dispose) setTimeout(() => temporary.dispose(), 5000);
    }
  }

  async function preupload(wrapper, sw) {
    try {
      await waitForTextures(wrapper);
      sw.lap('テクスチャのデコード待ち');
      parent.add(wrapper);
      await prepare(wrapper, (name) => sw.lap(name));
    } catch (e) {
      console.warn(e);
    }
    wrapper.visible = true;
  }

  async function mount(
    model,
    fileName,
    { imageEntries = [], vrm = null, unityMaterials, meshMaterials, texturesSettled, definition = null }
  ) {
    const sw = stopwatch('表示の準備');
    loadingUI.set('setup', 0, fileName);
    await nextFrame();
    // モデル内のテクスチャ参照が読み込まれるのを待つ（最大1.5秒）。失敗した参照も完了として扱う
    const timeout = new Promise((resolve) => setTimeout(resolve, 1500));
    await Promise.race([texturesSettled ? texturesSettled() : waitForTextures(model), timeout]);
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
      await show(wrapper, model, fileName, { imageEntries, vrm, unityMaterials, meshMaterials, definition, sw });
    } catch (error) {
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
  }

  // 読み込んだモデル（wrapper の子の model）の材質・ボーン・大きさを整えて表示する
  async function show(wrapper, model, fileName, options) {
    const { imageEntries, vrm, unityMaterials, meshMaterials, definition, sw } = options;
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
    if (definition) {
      // カスタマイズの設定は、標準のモデルだけに反映する。読み込んだファイルでは標準の見た目にする
      state.customizer = createCustomizer(definition, model);
      customDefinition = definition;
      if (loadingDefault) await state.customizer.set(customValue(selected));
    }
    // VRM でない場合は自然な A ポーズを適用する
    state.bones = setupNaturalPoseAndBones(model, vrm);
    const height = (loadingDefault && defaultModel()?.height) || AVATAR_HEIGHT;
    fitAvatar(wrapper, model, height);
    state.overhead = createOverheadAnchor(wrapper, state.bones, height);
    // 描画の準備を待つ間も揺れものが動くため、共有に使う初期姿勢は、待つ前に記録する。
    // 後で記録すると、揺れて乱れた髪の形が、ほかの参加者の画面で基準になる
    captureSharedRestPose(wrapper);
    stabilizeVrmSprings(vrm);
    recordHipHeight(state.bones);
    sw.lap('材質・ボーン・大きさ');

    loadingUI.set('upload', 0, fileName);
    await nextFrame();
    await preupload(wrapper, sw);
    loadingUI.set('upload', 1, fileName);

    state.root = wrapper;
    parent.add(wrapper);
    collectExpressions(wrapper, vrm, fileName);
    parts = definition && loadingDefault ? [] : collectAvatarParts(model, pendingPartSettings);
    pendingPartSettings = null;
    state.height = height;
    state.name = loadingDefault ? defaultName() : fileName;
    debugLog('loaded', {
      file: fileName,
      texturePool: texturePool.map((im) => im.name),
      clothTargets: clothTargets.map((c) => ({ material: c.mat.name, variants: c.variants.map((v) => v.name) }))
    });
  }

  // 展開済みのファイル一覧からアバターを組み立てる（保管したアバターの復元でも使う）
  async function loadEntries(fileEntries, restoring = false) {
    // ここから作る URL は新しいアバター用。前のアバター分は表示を差し替えた後に解放する
    textures.retire();
    const mountBefore = mountCount;
    const sw = stopwatch('読み込み');
    const urlByPath = new Map();
    const urlByName = new Map();
    const imageEntries = [];
    const unityMaterials = await readUnityMaterials(fileEntries);
    sw.lap('.mat の読み取り');

    // 画像の変換と登録。同じ名前・同じサイズの画像（Unity 側と配布フォルダの重複など）は1回だけ変換する
    const imageFiles = fileEntries.filter((item) => /\.(png|jpg|jpeg|bmp|webp|tga|sph|spa)$/i.test(item.name));
    const urlCache = new Map();
    const pooledKeys = new Set();
    let imagesDone = 0;
    loadingUI.set('images', 0, t('metaroom.avatar.images', { count: imageFiles.length }));
    await Promise.all(
      imageFiles.map(async (item) => {
        const dupKey = `${item.name.toLowerCase()}:${item.blob.size}`;
        let urlPromise = urlCache.get(dupKey);
        if (!urlPromise) {
          urlPromise = /\.tga$/i.test(item.name)
            ? textures.addTga(item.blob)
            : textures.addImage(item.blob, guessMimeType(item.name));
          urlCache.set(dupKey, urlPromise);
        }
        const url = await urlPromise;
        loadingUI.set('images', ++imagesDone / imageFiles.length, item.name);
        if (!url) return;
        urlByPath.set(item.path, url);
        urlByName.set(item.name.toLowerCase(), url);
        if (item.guid) urlByName.set(item.guid.toLowerCase(), url);
        // GUID 照合用に重複分も登録するが、候補一覧（名前一致での選択や切り替え）には1枚だけ入れる
        if (/\.(png|jpg|jpeg|bmp|webp|tga)$/i.test(item.name)) {
          if (!item.guid && pooledKeys.has(dupKey)) return;
          pooledKeys.add(dupKey);
          imageEntries.push({ name: item.name, path: item.path, guid: item.guid || '', dataUrl: url });
        }
      })
    );
    sw.lap('画像の準備');
    // .mat に割り当てられた画像は表示に使うため、モデルの解析と並行して縮小を始めておく
    const matGuids = new Set([...unityMaterials.values()].map((v) => v.guid));
    textures.prewarm(
      imageEntries.filter((im) => im.guid && matGuids.has(im.guid.toLowerCase())).map((im) => im.dataUrl)
    );
    debugLog('files', {
      files: fileEntries.map((f) => `${f.path}${f.guid ? ` [${f.guid}]` : ''} (${f.blob.size} B)`),
      images: imageEntries.map((im) => im.name)
    });

    const candidates = fileEntries.filter((item) => /\.(vrm|glb|gltf|pmx|pmd|fbx)$/i.test(item.name));
    if (candidates.length === 0) {
      showToast(t('metaroom.avatar.noModel'));
      return;
    }
    // 同じ優先度なら、材質や表示の設定をたどれる UnityPackage 内のモデル（guid がある）を選ぶ
    candidates.sort(
      (a, b) => modelPriority(b.name) - modelPriority(a.name) || !!b.guid - !!a.guid || b.blob.size - a.blob.size
    );
    const target = candidates[0];
    const ext = target.name.split('.').pop().toLowerCase();
    // モデルの .meta に材質の割り当てがあれば、名前の照合より優先する
    const unityModel = await readUnityModelSettings(fileEntries, target);
    for (const [name, matGuid] of unityModel.materials) {
      const info = [...unityMaterials.values()].find((v) => v.matGuid === matGuid);
      if (info) unityMaterials.set(name, info);
    }
    // Unity 側のシェイプキー既定値を読む（表示時に FBX へ反映する）
    loadingUI.set('parse', 0, t('metaroom.avatar.readingExpressions'));
    try {
      pendingBlendShapeDefaults = await readUnityBlendShapeDefaults(fileEntries, target);
    } catch (e) {
      console.warn(e);
      pendingBlendShapeDefaults = null;
    }

    // アーカイブ内のテクスチャを、パスかファイル名で探す
    const manager = new THREE.LoadingManager();
    const texturesSettled = trackPendingLoads(manager);
    manager.setURLModifier((url) => {
      if (url.startsWith('data:')) return url;
      const clean = decodeURIComponent(url).replace(/\\/g, '/');
      if (urlByPath.has(clean)) return urlByPath.get(clean);
      return urlByName.get(clean.split('/').pop().toLowerCase()) ?? url;
    });
    const common = { imageEntries, unityMaterials, meshMaterials: unityModel.meshMaterials, texturesSettled };

    try {
      if (ext === 'vrm' || ext === 'glb' || ext === 'gltf') {
        const loader = new GLTFLoader(manager);
        if (ext === 'vrm') loader.register((parser) => new VRMLoaderPlugin(parser));
        const buf = await target.blob.arrayBuffer();
        loadingUI.set('parse', 0.1, target.name);
        await nextFrame();
        let gltf;
        try {
          gltf = await loader.parseAsync(buf, '');
        } catch (err) {
          console.error(err);
          showToast(t('metaroom.avatar.parseFailed', { format: 'GLTF/VRM' }));
          return;
        }
        const vrm = gltf.userData.vrm || null;
        if (vrm) VRMUtils.rotateVRM0(vrm);
        await mount(vrm ? vrm.scene : gltf.scene, target.name, {
          ...common,
          vrm,
          definition: readCustomization(gltf.parser)
        });
      } else if (ext === 'fbx') {
        // FBX と MMD の読み込み処理は大きいため、使うときだけ取得する。FBXLoader はシェイプキーの生成を省ける改変版
        const { FBXLoader } = await import('@metaroom/avatar/vendor/FBXLoader.js');
        const loader = new FBXLoader(manager);
        // 使わないシェイプキーは表示後に削除するため、最初から生成しない（数百個あると解析時間の大半を占める）。
        // 生成するのは、表情に使うものと、Unity 側で重みが名前で設定されたものだけ。番号で設定されている場合は全部生成する
        const defaults = pendingBlendShapeDefaults;
        if (!defaults) loader.morphTargetFilter = isExpressionMorph;
        else if (defaults.byIndex.size === 0) {
          const named = new Set([...defaults.byName.values()].flatMap((m) => [...m.keys()]));
          loader.morphTargetFilter = (name) => isExpressionMorph(name) || named.has(name);
        }
        const buf = await target.blob.arrayBuffer();
        // FBX の解析は分割できないため、直前に進捗表示を描画しておく
        loadingUI.set('parse', 0.1, `${target.name}（${(buf.byteLength / 1048576).toFixed(1)} MB）`);
        await nextFrame();
        const model = loader.parse(buf, '');
        hideInactiveObjects(model, unityModel.inactive);
        await mount(model, target.name, common);
      } else {
        urlByName.set(target.name.toLowerCase(), textures.track(target.blob));
        const { MMDLoader } = await import('./mmd-loader.js');
        const loader = new MMDLoader(manager);
        loadingUI.set('parse', 0.1, target.name);
        await nextFrame();
        let mesh;
        try {
          mesh = await loader.loadAsync(target.name);
        } catch (err) {
          console.error(err);
          showToast(t('metaroom.avatar.parseFailed', { format: 'MMD' }));
          return;
        }
        await mount(mesh, target.name, common);
      }
    } catch (err) {
      console.error(err);
      showToast(t('metaroom.avatar.error'));
    }
    sw.end();
    if (mountCount === mountBefore) return;
    sources.set(state.root, { entries: fileEntries });
    defaultRoot = loadingDefault ? state.root : null;
    notify();
    // 表示できたアバターだけを保管する（復元時は保管済みのため不要）
    if (!restoring) avatarSession?.save(fileEntries, serializeParts()).catch((e) => console.warn(e));
  }

  // ファイルの選択画面を開き、選んだファイルを読み込む（クリックなどの操作の中で呼ぶ）
  let picker = null;
  function pickFiles() {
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
    try {
      const entries = await extractAvatarFiles(files, {
        fflate,
        onProgress: (ratio, text) => loadingUI.set('extract', ratio, text)
      });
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
    const model = defaultModel();
    if (!model || loading) return;
    loading = loadingDefault = true;
    try {
      const response = await fetch(model.url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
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
    if (!carriedUrl || loading) return false;
    loading = true;
    loadingUI.show();
    loadingUI.set('extract', 0, '');
    let blob;
    try {
      const response = await fetch(carriedUrl, { credentials: 'omit' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      blob = await response.blob();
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
  async function restore() {
    if (await loadCarriedFiles()) return;
    if (carriedChoice) avatarSession?.clear();
    else if (!(await loadCarried())) await restoreSession();
    if (sources.has(state.root)) return;
    if (defaultModel()) await loadDefault();
    else notify();
  }
  // 元のタブから受け取ったファイルのアバターを読み込む。表示できたら true
  async function loadCarriedFiles() {
    const value = await carriedFiles;
    const entries = validEntries(value?.entries);
    if (!entries || loading) return false;
    pendingPartSettings = Array.isArray(value.parts) ? value.parts : [];
    loading = true;
    loadingUI.show();
    loadingUI.set('images', 0, t('metaroom.avatar.restoring'));
    await nextFrame();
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
    if (!avatarSession) return;
    try {
      const saved = await avatarSession.load();
      if (!saved || loading) return;
      pendingPartSettings = saved.parts;
      loading = true;
      loadingUI.show();
      loadingUI.set('images', 0, t('metaroom.avatar.restoring'));
      await nextFrame();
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
      return state.root && state.root === defaultRoot ? selected : null;
    },
    // 表示中の標準のモデルのカスタマイズ { definition, value, set(value) }。対応していないアバターでは null
    get customization() {
      return currentCustomization();
    },
    // マルチプレイで、ほかの参加者が使用している標準のモデルを用意する
    defaultAvatars,
    isLoading: () => loading,
    loadFiles,
    pickFiles,
    loadEntries,
    restore,
    reset,
    cycleClothTexture,
    togglePart,
    hasSource: (root) => sources.has(root),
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
    annotateShared: (source, target) =>
      annotateSharedGaze(source, target, { root: state.root, vrm: state.vrm, rig: state.bones || state.defaultParts })
  };
}
