// PeerJSの仲介サーバーの代わり。ページの最初に読み込む。同じChromeの画面どうしで、宛先付きの伝言を渡す
const Native = WebSocket;
WebSocket = class extends EventTarget {
  readyState = 0;
  constructor(url, ...rest) {
    if (!/peerjs/.test(url)) return new Native(url, ...rest);
    super();
    this.id = new URL(url).searchParams.get('id');
    this.channel = new BroadcastChannel('broker');
    this.channel.onmessage = ({ data }) => { if (data.dst === this.id) this.deliver(data); };
    setTimeout(() => { this.readyState = 1; this.onopen?.({}); this.deliver({ type: 'OPEN' }); });
  }
  deliver(message) { this.onmessage?.({ data: JSON.stringify(message) }); }
  send(text) { const message = JSON.parse(text); if (message.dst) this.channel.postMessage({ ...message, src: this.id }); }
  close() { this.readyState = 3; this.channel.close(); this.onclose?.({}); }
};
WebSocket.OPEN = 1;
