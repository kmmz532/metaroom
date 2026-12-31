// PeerJS は、読み込まれた時点で接続を1つ試しに開き、使える機能を調べる（Chrome で約1秒、画面が固まる）。
// 1ファイルにまとめた版では、使わないページでも起動時に実行されるため、初めて参照されたときに調べるように変える。
const START = 'this.supports = function() {';
const END = 'return supported;\n        }()';

export function deferPeerSupport(code) {
  const from = code.indexOf(START), to = code.indexOf(END, from);
  if (from < 0 || to < 0 || code.indexOf(START, from + 1) >= 0)
    throw new Error('PeerJS の書き方が変わったため、機能の確認を遅らせられません（scripts/lazy-peerjs-support.mjs）');
  const body = code.slice(from + START.length, to);
  return `${code.slice(0, from)}Object.defineProperty(this, 'supports', { configurable: true, get: () => {
          const value = (() => {${body}return supported;
          })();
          Object.defineProperty(this, 'supports', { value });
          return value;
        } })${code.slice(to + END.length)}`;
}

export const lazyPeerSupport = () => ({
  name: 'lazy-peerjs-support',
  transform: (code, id) => (/[\\/]peerjs[\\/]dist[\\/]bundler\.mjs$/.test(id.split('?')[0]) ? { code: deferPeerSupport(code), map: null } : null)
});
