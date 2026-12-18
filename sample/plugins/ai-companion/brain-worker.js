// 会話モデルを Transformers.js で動かす Worker。モデルはブラウザーが Hugging Face から取得し、Cache API に保存する
import { env, InterruptableStoppingCriteria, pipeline } from '@huggingface/transformers';
import { DEFAULT_MODEL, MODEL_PROFILES } from './model.js';

let reported = 0;
function progress_callback() {
  const now = Date.now();
  if (now - reported < 1000) return;
  reported = now;
  postMessage({ type: 'progress' });
}
async function load(profile) {
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
  if (!adapter) return null;
  // 16ビット浮動小数点に対応しない GPU では、少し大きい q4 を使う
  const dtype = adapter.features.has('shader-f16') && profile.sizes.q4f16 ? 'q4f16' : 'q4';
  postMessage({ type: 'configuration', dtype, fp16: dtype === 'q4f16' });
  const generate = await pipeline('text-generation', profile.id, { revision: profile.revision, device: 'webgpu', dtype, progress_callback });
  // 実際に生成できることを確かめ、シェーダーの準備も済ませる
  await generate([{ role: 'user', content: 'こんにちは' }], { max_new_tokens: 1, ...(profile.thinkingTemplate && {tokenizer_encode_kwargs:{enable_thinking:false}}) });
  // Observe the device actually used by ONNX Runtime, when exposed by its backend.
  const device = env.backends.onnx.webgpu?.device;
  device?.lost?.then(info => postMessage({ type: 'device-lost', message: 'WebGPU device lost: ' + info.reason + ' ' + info.message }));
  device?.addEventListener?.('uncapturederror', event => console.error('AI companion WebGPU:', event.error.message));
  return generate;
}
let loading;
let profile=DEFAULT_MODEL;
function initialize(modelId) {
  if(loading)return;
  profile=Object.hasOwn(MODEL_PROFILES,modelId)?MODEL_PROFILES[modelId]:DEFAULT_MODEL;
  loading=load(profile);
  loading.then(
  (generate) => postMessage({ type: generate ? 'ready' : 'unsupported' }),
  (error) => postMessage({ type: 'error', message: String(error?.message || error) })
);
}

let queue = Promise.resolve();
const pending = new Map();
onmessage = ({ data: { type, id, messages, structured, tools, temperature, maxNewTokens, modelId, reasoning } }) => {
  if(type==='initialize'){initialize(modelId);return;}
  if (type === 'cancel') { pending.get(id)?.interrupt(); return; }
  const stopping = new InterruptableStoppingCriteria();
  pending.set(id, stopping);
  queue = queue.then(async () => {
    let text = '';
    let reason = null;
    try {
      if(!loading)initialize(DEFAULT_MODEL.id);
      const generate = await loading;
      if (stopping.interrupted) return;
      const think = Boolean(profile.thinkingTemplate && reasoning);
      const [output] = await generate(messages, {
        max_new_tokens: Number.isInteger(maxNewTokens) ? Math.max(1,Math.min(think ? 1024 : 192,maxNewTokens)) : think ? 1024 : structured ? 192 : 64,
        stopping_criteria: stopping,
        return_full_text: false,
        // ツールを選ぶ回も少しだけ揺らし、同じ入力に毎回同じ返事をしないようにする
        do_sample: true,
        temperature: temperature ?? (think ? 0.6 : structured ? 0.3 : 0.5),
        top_k: think ? 20 : 50,
        ...(think && {top_p:0.95}),
        repetition_penalty: structured ? 1.05 : 1.12,
        ...((tools?.length || profile.thinkingTemplate) && { tokenizer_encode_kwargs: { ...(tools?.length && {tools}), ...(profile.thinkingTemplate && {enable_thinking:think}) } })
      });
      const generated=output?.generated_text;
      text=typeof generated==='string'?generated:generated?.at(-1)?.content??'';
      if(typeof text!=='string')text='';
      if (think) {
        const end = text.indexOf('</think>');
        const thought = (end < 0 ? text : text.slice(0, end)).replace(/^\s*<think>\s*/, '').trim();
        if (thought && !stopping.interrupted) postMessage({ type: 'thought', id, text: thought });
        if (end < 0) reason = 'reasoning-incomplete';
        text = end < 0 ? '' : text.slice(end + 8);
      }
      if(profile.thinkingTemplate)text=text.replace(/<think>[\s\S]*?<\/think>/g,'').replace(/<think>[\s\S]*$/,'').replace(/^\s*<\/think>/,'').trim();
    } catch (error) {
      if (stopping.interrupted) return;
      console.error('AI companion reply failed', error);
      postMessage({ type: 'reply-error', id, message: String(error?.message || error) });
      return;
    } finally { pending.delete(id); }
    if (!stopping.interrupted) postMessage({ type: 'reply', id, text, reason: reason ?? (text.trim() ? null : 'empty-output') });
  });
};
