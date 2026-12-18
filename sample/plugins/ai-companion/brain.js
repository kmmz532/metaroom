// 会話モデルの窓口。モデルの読み込みと文の生成は、描画を止めないよう Worker で行う
const STALLED_MS = 90000;
const createWorker = () => new Worker(new URL('./brain-worker.js', import.meta.url), { type: 'module' });

export function createBrain({ onStatus = () => {}, spawn = createWorker, gpu = () => navigator.gpu, stalledMs = STALLED_MS } = {}) {
  let worker = null;
  let watch = 0;
  let retries = 0;
  let status = 'off';
  let serial = 0;
  const waiting = new Map();
  function setStatus(next, detail) {
    status = next;
    onStatus(next, detail);
  }
  // GPU の準備が、エラーを出さずに止まることがある。進まなければ1度だけやり直す
  function watchLoading() {
    clearTimeout(watch);
    watch = setTimeout(() => {
      console.error('AI companion model loading stalled');
      worker.terminate();
      if (retries++ < 1) launch();
      else stop('failed');
    }, stalledMs);
  }
  function stop(next = 'off') {
    clearTimeout(watch);
    worker?.terminate();
    worker = null;
    for (const resolve of waiting.values()) resolve('');
    waiting.clear();
    setStatus(next);
  }
  function launch() {
    worker = spawn();
    watchLoading();
    worker.onmessage = ({ data }) => {
      if (data.type === 'unsupported') stop('unsupported');
      else if (data.type === 'progress') watchLoading();
      else if (data.type === 'ready') {
        clearTimeout(watch);
        setStatus('ready');
      } else if (data.type === 'error') {
        console.error('AI companion model failed', data.message);
        stop('failed');
      } else if (data.type === 'reply') {
        waiting.get(data.id)?.(data.text);
        waiting.delete(data.id);
      }
    };
    worker.onerror = (event) => {
      console.error('AI companion worker failed', event.message);
      stop('failed');
    };
  }
  return {
    status: () => status,
    start() {
      if (worker) return;
      if (!gpu()) return setStatus('unsupported');
      retries = 0;
      setStatus('loading');
      launch();
    },
    stop,
    // 返事を作れなければ空文字列を返す
    reply(messages,{structured=false,tools=null,temperature}={}) {
      if (status !== 'ready') return Promise.resolve('');
      return new Promise((resolve) => {
        const id = ++serial;
        waiting.set(id, resolve);
        worker.postMessage({ id, messages, structured, tools, temperature });
      });
    }
  };
}
