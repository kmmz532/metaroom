// 参加者から壊れたアバターや不正な案内が届いても、仮の姿のまま続けられることを確かめる
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { CHUNK_SIZE } from '@metaroom/p2p/chunk-transfer.js';
import { createAvatarExchange } from '../src/plugins/multiplayer/avatar-exchange.js';

const HASH = 'a'.repeat(64);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const wait = globalThis.setTimeout;
const settle = () => new Promise((done) => wait(done, 30));
// 転送の時間切れを待つタイマー（数分）で、テストの終了を遅らせない
globalThis.setTimeout = (...args) => wait(...args).unref();

function setup({ isHost = false } = {}) {
  const sent = [], progress = { textContent: '' };
  const element = { value: 'local' };
  const link = { peer: 'peer', open: true };
  const remote = { mesh: { visible: true } };
  const acquired = [];
  const exchange = createAvatarExchange({
    session: { isHost, selfId: 'me', links: new Map([['peer', link]]) },
    members: new Set(['peer', 'other']),
    remotes: new Map([['peer', remote]]),
    avatar: {
      root: null, modelId: null, heightScale: 1, sourceIdentity: async () => null, hasSource: () => false,
      defaultAvatars: {
        has: (id) => id === 'pixel',
        acquire: async (id) => { acquired.push(id); throw new Error('取得できません'); }
      }
    },
    scene: { add() { throw new Error('壊れたアバターを表示してはいけない'); } },
    panel: { querySelector: (name) => (name === '[data-avatar-progress]' ? progress : element) },
    t: (key) => key,
    send: (_link, message) => sent.push(message),
    broadcast: (message) => sent.push(message),
    createController: () => ({}),
    sharePreferenceKey: 'test'
  });
  const receive = (message) => exchange.receive(link, { id: 'peer', to: 'me', hash: HASH, ...message });
  const offer = async (over = {}) => {
    await receive({ type: 'avatar-offer', mode: 'public', ...over });
    await settle();
  };
  const requests = () => sent.filter(({ type }) => type === 'avatar-request').length;
  return { exchange, receive, offer, sent, progress, remote, requests, acquired };
}
async function upload(it, bytes, begin = {}) {
  await it.receive({ type: 'avatar-begin', size: bytes.length, payloadHash: sha256(bytes), ...begin });
  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE)
    await it.receive({ type: 'avatar-chunk', offset, bytes: bytes.slice(offset, offset + CHUNK_SIZE).buffer });
  await settle();
}

test('不正な案内は無視し、要求を出さない', async (t) => {
  const it = setup();
  t.after(() => it.exchange.reset());
  for (const bad of [{ hash: 'x' }, { hash: 5 }, { hash: undefined }, { mode: 'secret' }, { id: 'stranger' }, { id: 'a'.repeat(100) }, { id: 5 }])
    await it.offer(bad);
  assert.equal(it.requests(), 0);
  await it.offer();
  assert.equal(it.requests(), 1);
});

test('壊れた本体は失敗として扱い、仮の姿を残して同じ物を繰り返し求めない', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const broken = new Uint8Array(CHUNK_SIZE + 100).fill(7);
  for (const begin of [{}, { payloadHash: HASH }]) {
    const it = setup();
    t.after(() => it.exchange.reset());
    await it.offer();
    await upload(it, broken, begin);
    assert.equal(it.sent.at(-1).type, 'avatar-ack');
    assert.equal(it.sent.at(-1).ok, false);
    assert.equal(it.exchange.refs.size, 0);
    assert.equal(it.remote.mesh.visible, true);
    assert.match(it.progress.textContent, /receive\.failed/);
    await it.offer();
    assert.equal(it.requests(), 1);
    // 別のアバターに変えれば、改めて求める
    await it.offer({ hash: 'b'.repeat(64) });
    assert.equal(it.requests(), 2);
  }
});

test('大きさ・順番・型の合わない本体を受け取らない', async (t) => {
  const it = setup();
  t.after(() => it.exchange.reset());
  await it.offer();
  for (const size of [0, -1, 1.5, '100', 2 ** 40]) await it.receive({ type: 'avatar-begin', size, payloadHash: HASH });
  await it.receive({ type: 'avatar-chunk', offset: 0, bytes: new ArrayBuffer(10) });
  assert.equal(it.progress.textContent, '');
  await it.receive({ type: 'avatar-begin', size: 100, payloadHash: HASH });
  for (const bad of [{ offset: 5, bytes: new ArrayBuffer(100) }, { offset: 0, bytes: new ArrayBuffer(500) }, { offset: 0, bytes: 'text' }, { offset: 0 }])
    await it.receive({ type: 'avatar-chunk', ...bad });
  assert.equal(it.sent.some(({ type }) => type === 'avatar-ack'), false);
  await it.receive({ type: 'avatar-failed' });
  assert.match(it.progress.textContent, /sendFailed/);
});

test('標準アバターを取得できなければ、仮の姿を残して繰り返し取得しない', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const it = setup();
  t.after(() => it.exchange.reset());
  await it.offer({ hash: null, model: 'pixel' });
  await it.offer({ hash: null, model: 'pixel' });
  assert.deepEqual(it.acquired, ['pixel']);
  assert.equal(it.remote.mesh.visible, true);
});

test('Host は、確かめた項目だけを中継し、送信元を接続の id にする', async (t) => {
  const it = setup({ isHost: true });
  t.after(() => it.exchange.reset());
  await it.offer({ id: 'other', source: 'x'.repeat(20000), junk: 'x'.repeat(20000), heightScale: 1e9 });
  const relayed = it.sent.find(({ type }) => type === 'avatar-offer');
  assert.equal(relayed.id, 'peer');
  assert.equal(relayed.source, null);
  assert.equal('junk' in relayed, false);
  assert.ok(relayed.heightScale < 10);
});
