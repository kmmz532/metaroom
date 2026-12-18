// 会話に使うモデル
export const MODEL = 'LiquidAI/LFM2.5-1.2B-JP-202606-ONNX';
export const REVISION = '01b5a0a33d22253d5ee52b367d2375eeb113b7cd';
export const MODEL_PROFILES = Object.freeze({
  [MODEL]: Object.freeze({ id: MODEL, label: 'LFM2.5 1.2B JP', revision: REVISION, reasoning: false, sizes: Object.freeze({ q4f16: 744, q4: 834 }) }),
  'onnx-community/Qwen3-0.6B-ONNX': Object.freeze({id:'onnx-community/Qwen3-0.6B-ONNX',label:'Qwen3 0.6B',revision:'a7b503b1c3f7e98e8f80b6d565f47807a5007d9c',reasoning:false,thinkingTemplate:true,sizes:Object.freeze({q4f16:570,q4:919})}),
  'onnx-community/granite-4.0-350m-ONNX-web': Object.freeze({id:'onnx-community/granite-4.0-350m-ONNX-web',label:'Granite 4.0 350M',revision:'6c9a6f6',reasoning:false,sizes:Object.freeze({q4f16:350,q4:576})}),
  'onnx-community/sarashina2.2-0.5b-instruct-v0.1-ONNX': Object.freeze({id:'onnx-community/sarashina2.2-0.5b-instruct-v0.1-ONNX',label:'Sarashina 2.2 0.5B JP',revision:'5569f34',reasoning:false,sizes:Object.freeze({q4:939})})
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
