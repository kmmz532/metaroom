// 会話モデルを Transformers.js で動かす Worker。モデルはブラウザーが Hugging Face から取得し、Cache API に保存する
import { pipeline } from '@huggingface/transformers';
import { MODEL, REVISION } from './model.js';

let reported = 0;
function progress_callback() {
  const now = Date.now();
  if (now - reported < 1000) return;
  reported = now;
  postMessage({ type: 'progress' });
}
async function load() {
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
  if (!adapter) return null;
  // 16ビット浮動小数点に対応しない GPU では、少し大きい q4 を使う
  const dtype = adapter.features.has('shader-f16') ? 'q4f16' : 'q4';
  const generate = await pipeline('text-generation', MODEL, { revision: REVISION, device: 'webgpu', dtype, progress_callback });
  // 実際に生成できることを確かめ、シェーダーの準備も済ませる
  await generate([{ role: 'user', content: 'こんにちは' }], { max_new_tokens: 1 });
  return generate;
}
const loading = load();
loading.then(
  (generate) => postMessage({ type: generate ? 'ready' : 'unsupported' }),
  (error) => postMessage({ type: 'error', message: String(error?.message || error) })
);

let queue = Promise.resolve();
onmessage = ({ data: { id, messages, structured, tools, temperature } }) => {
  queue = queue.then(async () => {
    let text = '';
    try {
      const generate = await loading;
      const [output] = await generate(messages, {
        max_new_tokens: structured ? 192 : 64,
        return_full_text: false,
        // ツールを選ぶ回も少しだけ揺らし、同じ入力に毎回同じ返事をしないようにする
        do_sample: true,
        temperature: temperature ?? (structured ? 0.3 : 0.5),
        top_k: 50,
        repetition_penalty: 1.05,
        ...(tools?.length && { tokenizer_encode_kwargs: { tools } })
      });
      const generated=output?.generated_text;
      text=typeof generated==='string'?generated:generated?.at(-1)?.content??'';
      if(typeof text!=='string')text='';
    } catch (error) {
      console.error('AI companion reply failed', error);
    }
    postMessage({ type: 'reply', id, text });
  });
};
