// 会話モデルの窓口。モデルの読み込みと文の生成は、描画を止めないよう Worker で行う
export function createBrain({ onStatus = () => {} } = {}) {
  let worker = null;
  let status = 'off';
  let serial = 0;
  const waiting = new Map();
  function setStatus(next, detail) {
    status = next;
    onStatus(next, detail);
  }
  function stop(next = 'off') {
    worker?.terminate();
    worker = null;
    for (const resolve of waiting.values()) resolve('');
    waiting.clear();
    setStatus(next);
  }
  return {
    status: () => status,
    start() {
      if (worker) return;
      if (!navigator.gpu) return setStatus('unsupported');
      setStatus('loading');
      worker = new Worker(new URL('./brain-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        if (data.type === 'ready') setStatus('ready');
        else if (data.type === 'error') {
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
    },
    stop,
    // 返事を作れなければ空文字列を返す
    reply(messages) {
      if (status !== 'ready') return Promise.resolve('');
      return new Promise((resolve) => {
        const id = ++serial;
        waiting.set(id, resolve);
        worker.postMessage({ id, messages });
      });
    }
  };
}
