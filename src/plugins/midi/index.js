// MIDI入力のプラグイン。gamepad と同じ「汎用入力」の標準プラグインで、
// 既定プラグインセットには入れない（使う部屋・楽器が任意登録する）。
//
// 許可要求（navigator.requestMIDIAccess）は登録時には行わず、
// ensureConnected() を呼んだとき（＝利用者が楽器を操作したとき）に遅延する。
// 未対応ブラウザ・許可拒否・機器なしでも例外を投げず、状態を返すだけにする。
//
//   import midiPlugin from 'metaroom/plugins/midi';
//   host.use(midiPlugin());
//   const midi = host.plugins.get('midi');
//   midi.onEvent((event, inputName) => { ... }); // noteOn / noteOff / pedal
//   await midi.ensureConnected(); // 'connected' | 'unavailable' | 'denied'
//   midi.state(); // { state: 'idle'|'connecting'|'connected'|'unavailable'|'denied', inputs: [名前] }
//
// フックでも受けられる: hooks.on('midi:event', (event, inputName) => ...)
// 状態が変わると hooks.emit('midi:state', { state, inputs })。
// 機器の抜き差し（statechange）にも追従し、後から挿した機器も使える。

// MIDIメッセージ（Uint8Array）をイベントへ。関係ないメッセージは null。
// note on（ベロシティ0は note off 扱い）・note off・CC64（ダンパーペダル）だけを扱う。
export function parseMidiMessage(data) {
  if (!data || data.length < 2) return null;
  const status = data[0] & 0xf0;
  const channel = data[0] & 0x0f;
  const note = data[1] & 0x7f;
  const value = data.length > 2 ? data[2] & 0x7f : 0;
  if (status === 0x90 && value > 0)
    return { type: 'noteOn', channel, note, velocity: value };
  if (status === 0x80 || (status === 0x90 && value === 0))
    return { type: 'noteOff', channel, note, velocity: value };
  if (status === 0xb0 && note === 64)
    return { type: 'pedal', channel, down: value >= 64, value };
  return null;
}

// Web MIDI への接続。navigatorLike はテストで差し替えられる。
// 戻り値: { state: 'connected'|'unavailable'|'denied', inputs: [名前], dispose() }
// onEvent には parseMidiMessage の結果と入力名が渡る。
// 機器の抜き差し（statechange）にも追従する。
export async function connectMidiInput({ navigatorLike, onEvent, onState } = {}) {
  const nav = navigatorLike ?? globalThis.navigator;
  if (!nav || typeof nav.requestMIDIAccess !== 'function') {
    onState?.({ state: 'unavailable', inputs: [] });
    return { state: 'unavailable', inputs: [], dispose() {} };
  }
  let access;
  try {
    access = await nav.requestMIDIAccess({ sysex: false });
  } catch {
    onState?.({ state: 'denied', inputs: [] });
    return { state: 'denied', inputs: [], dispose() {} };
  }
  const attached = new Set();
  const names = () => [...access.inputs.values()]
    .filter((input) => input.state !== 'disconnected')
    .map((input) => input.name || 'MIDI');
  const attach = () => {
    for (const input of access.inputs.values()) {
      if (attached.has(input)) continue;
      attached.add(input);
      input.onmidimessage = (message) => {
        const event = parseMidiMessage(message.data);
        if (event) onEvent?.(event, input.name || 'MIDI');
      };
    }
    onState?.({ state: 'connected', inputs: names() });
  };
  access.onstatechange = attach;
  attach();
  return {
    state: 'connected',
    inputs: names(),
    dispose() {
      access.onstatechange = null;
      for (const input of attached) input.onmidimessage = null;
      attached.clear();
    }
  };
}

export default function midiPlugin({ navigatorLike } = {}) {
  return {
    id: 'midi',
    hooks: ['midi:event', 'midi:state'],
    setup(context) {
      const handlers = new Set();
      let current = { state: 'idle', inputs: [] };
      let connection = null;
      let connecting = null;
      let disposed = false;
      const setState = (next) => {
        current = { state: next.state, inputs: [...(next.inputs ?? [])] };
        context?.hooks?.emit('midi:state', { ...current, inputs: [...current.inputs] });
      };
      const dispatch = (event, inputName) => {
        for (const handler of [...handlers]) {
          try { handler(event, inputName); } catch { /* 受け手の失敗で入力全体を止めない */ }
        }
        context?.hooks?.emit('midi:event', event, inputName);
      };
      // 許可要求はここで初めて行う。二度目以降は同じ結果を返す
      // （拒否された場合も再要求で利用者を煩わせない）。
      function ensureConnected() {
        if (connecting) return connecting;
        if (current.state === 'idle') setState({ state: 'connecting', inputs: [] });
        connecting = connectMidiInput({
          navigatorLike,
          onEvent: dispatch,
          onState: setState
        }).then((result) => {
          connection = result;
          if (disposed) result.dispose();
          return current.state;
        }).catch(() => {
          // connectMidiInput は例外を投げない作りだが、念のため状態に落とす。
          setState({ state: 'denied', inputs: [] });
          return current.state;
        });
        return connecting;
      }
      context?.onDispose?.(() => {
        disposed = true;
        handlers.clear();
        connection?.dispose();
        connection = null;
      });
      return {
        ensureConnected,
        // イベントの受け手を追加する。戻り値で解除できる。
        onEvent(handler) {
          if (typeof handler !== 'function')
            throw new Error('midi.onEvent: 関数を指定してください');
          handlers.add(handler);
          return () => handlers.delete(handler);
        },
        state: () => ({ state: current.state, inputs: [...current.inputs] }),
        connected: () => current.state === 'connected' && current.inputs.length > 0
      };
    }
  };
}
