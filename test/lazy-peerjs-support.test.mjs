import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { deferPeerSupport } from '../scripts/lazy-peerjs-support.mjs';

test('接続の機能は、初めて参照したときに1度だけ調べる', () => {
  const source = readFileSync(new URL('../node_modules/peerjs/dist/bundler.mjs', import.meta.url), 'utf8');
  const code = deferPeerSupport(source);
  // 実物から、機能を調べる部分だけを取り出して動かす
  const from = code.indexOf("Object.defineProperty(this, 'supports'"), to = code.indexOf('        this.validateId', from);
  const part = code.slice(from, to).replace(/,\s*\/\/[^\n]*\n$/, ';').replaceAll(/\$[\w$]+\$DEFAULT_CONFIG/g, '{}').replaceAll(/\$[\w$]+\$export\$\w+/g, 'browser');
  let opened = 0;
  class Connection {
    constructor() { opened++; }
    createDataChannel() { return { ordered: true, close() {} }; }
    close() {}
  }
  const browser = { isBrowserSupported: () => true, isWebRTCSupported: () => true, isIOS: false };
  const util = {};
  new Function('RTCPeerConnection', 'browser', part).call(util, Connection, browser);
  assert.equal(opened, 0);
  assert.equal(util.supports.data, true);
  assert.equal(util.supports.reliable, true);
  assert.equal(opened, 1);
});

test('PeerJS の書き方が変わったら、気付けるように止める', () => {
  assert.throws(() => deferPeerSupport('export const util = {};'), /PeerJS/);
});
