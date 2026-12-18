// 会話に使うモデル
export const MODEL = 'LiquidAI/LFM2.5-1.2B-JP-202606-ONNX';
export const REVISION = '01b5a0a33d22253d5ee52b367d2375eeb113b7cd';
export const MODEL_PROFILES = Object.freeze({
  [MODEL]: Object.freeze({ id: MODEL, label: 'LFM2.5 1.2B JP', revision: REVISION, reasoning: false }),
  'onnx-community/Qwen3-0.6B-ONNX': Object.freeze({id:'onnx-community/Qwen3-0.6B-ONNX',label:'Qwen3 0.6B',revision:'73cec0998040f94767c64bf28ae51b1c4185d1a8',reasoning:false,thinkingTemplate:true})
});
export const DEFAULT_MODEL = MODEL_PROFILES[MODEL];
const CACHE = 'transformers-cache'; // Transformers.js が使う既定の保存先

// ブラウザーに保存したモデルを消す。消したファイルの数を返す
export async function deleteModel(storage = globalThis.caches, modelId = MODEL) {
  if (!Object.hasOwn(MODEL_PROFILES,modelId)) return 0;
  if (!(await storage?.has(CACHE))) return 0;
  const cache = await storage.open(CACHE);
  const files = (await cache.keys()).filter(({ url }) => url.includes(`/${modelId}/`));
  await Promise.all(files.map((file) => cache.delete(file)));
  return files.length;
}
