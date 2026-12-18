// The model lives in a Worker so that inference cannot block rendering.
import { DEFAULT_MODEL, MODEL_PROFILES } from './model.js';
const STALLED_MS = 90000;
const GPU_ERROR = /device.{0,12}lost|gpu.{0,24}(?:lost|crash|error|memory)|GPUDevice|GPUBuffer|GPUQueue|out of memory|DXGI_ERROR/i;
const createWorker = () => new Worker(new URL('./brain-worker.js', import.meta.url), { type: 'module' });

export function createBrain({ onStatus = () => {}, spawn = createWorker, gpu = () => navigator.gpu, stalledMs = STALLED_MS, replyMs = STALLED_MS, modelId = DEFAULT_MODEL.id } = {}) {
  let selected = Object.hasOwn(MODEL_PROFILES,modelId)?MODEL_PROFILES[modelId]:DEFAULT_MODEL;
  let worker = null;
  let watch = 0;
  let retries = 0;
  let recoveries = 0;
  let status = 'off';
  let serial = 0;
  let lastError = null;
  let lastReplyReason = null;
  let configuration = null;
  const waiting = new Map();
  function setStatus(next, detail) {
    status = next;
    onStatus(next, detail);
  }
  function finish(id, text) {
    const request = waiting.get(id);
    if (!request) return;
    clearTimeout(request.timer);
    waiting.delete(id);
    request.resolve(text);
  }
  function shutdown() {
    clearTimeout(watch);
    worker?.terminate();
    worker = null;
    configuration = null;
    for (const id of waiting.keys()) finish(id, '');
  }
  function stop(next = 'off') {
    shutdown();
    setStatus(next);
  }
  function recover(detail) {
    lastError = detail;
    console.error('AI companion inference recovery:', detail);
    shutdown();
    if (recoveries++ < 1) {
      retries = 0;
      setStatus('recovering', detail);
      launch();
    } else stop('failed');
  }
  // A silent GPU/worker hang must not leave the user waiting forever.
  function watchLoading() {
    clearTimeout(watch);
    watch = setTimeout(() => {
      lastError = 'Model loading timed out';
      console.error('AI companion model loading stalled');
      shutdown();
      if (retries++ < 1) launch();
      else stop('failed');
    }, stalledMs);
  }
  function launch() {
    const current = worker = spawn();
    watchLoading();
    current.onmessage = ({ data }) => {
      if (worker !== current) return;
      if (data.type === 'unsupported') stop('unsupported');
      else if (data.type === 'configuration') configuration = { dtype: data.dtype, fp16: data.fp16 };
      else if (data.type === 'progress') watchLoading();
      else if (data.type === 'ready') {
        clearTimeout(watch);
        setStatus('ready');
      } else if (data.type === 'device-lost') recover(data.message || 'WebGPU device lost');
      else if (data.type === 'error') {
        lastError = data.message;
        console.error('AI companion model failed', data.message);
        if (GPU_ERROR.test(lastError)) recover(lastError);
        else stop('failed');
      } else if (data.type === 'reply-error') {
        if (!waiting.has(data.id)) return;
        lastError = data.message || 'Inference failed';
        if (GPU_ERROR.test(lastError)) recover(lastError);
        else {
          console.error('AI companion reply failed', lastError);
          finish(data.id, '');
          onStatus('replyFailed', lastError);
        }
      } else if (data.type === 'thought') {
        if (typeof data.text === 'string') waiting.get(data.id)?.onThought?.(data.text);
      } else if (data.type === 'reply') {
        if (!waiting.has(data.id)) return;
        lastError = null;
        lastReplyReason = data.reason ?? null;
        recoveries = 0;
        finish(data.id, data.text);
      }
    };
    current.postMessage({type:'initialize',modelId:selected.id});
    current.onerror = (event) => {
      if (worker !== current) return;
      if (status === 'ready') recover(event.message || 'Inference worker failed');
      else {
        lastError = event.message;
        console.error('AI companion worker failed', lastError);
        stop('failed');
      }
    };
  }
  return {
    status: () => status,
    inferring: () => waiting.size > 0,
    model: () => selected,
    configuration: () => configuration,
    selectModel(id) {
      const next=Object.hasOwn(MODEL_PROFILES,id)?MODEL_PROFILES[id]:null;
      if(!next||next===selected)return false;
      const running=Boolean(worker);
      shutdown();selected=next;
      if(running){retries=recoveries=0;lastError=null;setStatus('loading');launch();}
      return true;
    },
    lastError: () => lastError,
    lastReplyReason: () => lastReplyReason,
    start() {
      if (worker) return;
      if (!gpu()) return setStatus('unsupported');
      retries = recoveries = 0;
      lastError = null;
      setStatus('loading');
      launch();
    },
    stop,
    cancel() {
      for (const id of waiting.keys()) {
        try { worker?.postMessage({ type: 'cancel', id }); } catch {}
        finish(id, '');
      }
    },
    reply(messages, { structured = false, tools = null, temperature, maxNewTokens, reasoning = false, onThought } = {}) {
      lastReplyReason = null;
      if (status !== 'ready') return Promise.resolve('');
      return new Promise((resolve) => {
        const id = ++serial;
        const timer = setTimeout(() => recover('Inference timed out'), replyMs);
        waiting.set(id, { resolve, timer, onThought });
        try { worker.postMessage({ id, messages, structured, tools, temperature, maxNewTokens, reasoning }); }
        catch (error) { lastError = String(error?.message ?? error); finish(id, ''); onStatus('replyFailed', lastError); }
      });
    }
  };
}
