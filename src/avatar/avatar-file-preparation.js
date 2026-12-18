import * as THREE from 'three';
import { guessMimeType, trackPendingLoads } from '@metaroom/avatar/avatar-textures.js';
import { readUnityModelSettings } from '@metaroom/avatar/avatar-unity.js';
import { readUnityBlendShapeDefaults } from '@metaroom/avatar/avatar-mesh.js';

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


export function normalizePath(path) {
  const parts = [];
  for (const part of String(path ?? '').replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

export async function prepareAvatarFiles(fileEntries, { textures, loadingUI = {set(){}}, t = key => key, sw = {lap(){}}, debugLog = () => {} }) {
    let blendShapeDefaults = null;
    const candidates = fileEntries.filter((item) => /\.(vrm|glb|gltf|pmx|pmd|fbx)$/i.test(item.name));
    if (candidates.length === 0) {
      return null;
    }
    // 同じ優先度なら、材質や表示の設定をたどれる UnityPackage 内のモデル（guid がある）を選ぶ
    candidates.sort(
      (a, b) => modelPriority(b.name) - modelPriority(a.name) || !!b.guid - !!a.guid || b.blob.size - a.blob.size
    );
    const target = candidates[0];
    const urlByPath = new Map();
    const urlByName = new Map();
    const imageEntries = [];
    const unityMaterials = await readUnityMaterials(fileEntries);
    sw.lap('.mat の読み取り');

    // 画像の変換と登録。同一 Blob の画像は1回だけ変換する
    const imageFiles = fileEntries.filter((item) => /\.(png|jpg|jpeg|bmp|webp|tga|sph|spa)$/i.test(item.name));
    const urlCache = new Map();
    const pooledKeys = new Set();
    let imagesDone = 0;
    loadingUI.set('images', 0, t('metaroom.avatar.images', { count: imageFiles.length }));
    await Promise.all(
      imageFiles.map(async (item) => {
        const dupKey = item.blob;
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
        urlByPath.set(normalizePath(item.path), url);
        const name = item.name.toLowerCase();
        if (!urlByName.has(name)) urlByName.set(name, url);
        else if (urlByName.get(name) !== url) urlByName.set(name, null);
        if (item.guid) urlByName.set(item.guid.toLowerCase(), url);
        // GUID 照合用に重複分も登録するが、候補一覧（名前一致での選択や切り替え）には1枚だけ入れる
        if (/\.(png|jpg|jpeg|bmp|webp|tga)$/i.test(item.name)) {
          if (!item.guid && pooledKeys.has(dupKey)) return;
          pooledKeys.add(dupKey);
          imageEntries.push({ name: item.name, path: item.path, guid: item.guid || '', dataUrl: url });
        }
      })
    );
    // glTF の外部バッファは画像変換せず、そのまま登録する。
    for (const item of fileEntries.filter(item => /\.bin$/i.test(item.name))) {
      const url = textures.track(item.blob);
      urlByPath.set(normalizePath(item.path), url);
      const name = item.name.toLowerCase();
      if (!urlByName.has(name)) urlByName.set(name, url);
      else if (urlByName.get(name) !== url) urlByName.set(name, null);
    }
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

    // モデルの .meta に材質の割り当てがあれば、名前の照合より優先する
    const unityModel = await readUnityModelSettings(fileEntries, target);
    for (const [name, matGuid] of unityModel.materials) {
      const info = [...unityMaterials.values()].find((v) => v.matGuid === matGuid);
      if (info) unityMaterials.set(name, info);
    }
    // Unity 側のシェイプキー既定値を読む（表示時に FBX へ反映する）
    loadingUI.set('parse', 0, t('metaroom.avatar.readingExpressions'));
    try {
      blendShapeDefaults = await readUnityBlendShapeDefaults(fileEntries, target);
    } catch (e) {
      console.warn(e);
      blendShapeDefaults = null;
    }

    // アーカイブ内のテクスチャを、パスかファイル名で探す
    const manager = new THREE.LoadingManager();
    const texturesSettled = trackPendingLoads(manager);
    manager.setURLModifier((url) => {
      if (/^(data:|blob:|https?:)/i.test(url)) return url;
      let decoded = url;
      try { decoded = decodeURIComponent(url); } catch {}
      const clean = normalizePath(decoded);
      const directory = normalizePath(target.path).split('/').slice(0, -1).join('/');
      const relative = normalizePath(directory + '/' + decoded);
      return urlByPath.get(relative) ?? urlByPath.get(clean) ?? urlByName.get(clean.split('/').pop().toLowerCase()) ?? url;
    });
    const common = { imageEntries, unityMaterials, meshMaterials: unityModel.meshMaterials, texturesSettled };

    return { target, manager, urlByName, unityModel, blendShapeDefaults, common };
}
