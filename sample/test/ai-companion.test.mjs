import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearLine, findPath, freeSpotNear, isFree } from '../plugins/ai-companion/path.js';
import { createBrain } from '../plugins/ai-companion/brain.js';
import { deleteModel, MODEL, MODEL_PROFILES } from '../plugins/ai-companion/model.js';
import { cleanReply, readOrder } from '../plugins/ai-companion/orders.js';
import en from '../plugins/ai-companion/lang/en_us.json' with { type: 'json' };
import ja from '../plugins/ai-companion/lang/ja_jp.json' with { type: 'json' };

const bounds = { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };
test('paths go around obstacles and keep clearance on every segment', () => {
  const boxes = [{ minX: -0.2, maxX: 0.2, minZ: -5, maxZ: 3 }];
  const goal = { x: 3, z: -3 };
  const path = findPath({ x: -3, z: -3 }, goal, { boxes, bounds, done: (p) => Math.hypot(p.x - goal.x, p.z - goal.z) < 0.3 });
  assert.ok(path.length > 2);
  for (let i = 1; i < path.length; i++) assert.ok(clearLine(path[i - 1], path[i], boxes, 0.2));
  assert.ok(path.some((p) => p.z > 3));
});
test('an enclosed goal has no path', () => {
  const boxes = [{ minX: -0.2, maxX: 0.2, minZ: -6, maxZ: 6 }];
  assert.equal(findPath({ x: -3, z: 0 }, { x: 3, z: 0 }, { boxes, bounds, done: (p) => p.x > 2.8 }), null);
});
test('a spot beside the player is free and on the same side of a wall', () => {
  const boxes = [{ minX: -5, maxX: 5, minZ: -0.6, maxZ: -0.4 }];
  const spot = freeSpotNear({ x: 0, z: 0 }, 0, { boxes, bounds });
  assert.ok(isFree(spot, boxes, 0.22) && spot.z > -0.4);
});
test('orders are read from chat, and questions are left to conversation', () => {
  for (const [text, order] of [
    ['ついてきて', 'follow'], ['こっち来て', 'follow'], ['ちょっと待って！', 'wait'], ['鍵を探して', 'search'],
    ['隠れて', 'hide'], ['ドア開けて', 'open'], ['follow me', 'follow'], ['please hide', 'hide'], ['open the door', 'open']
  ]) assert.equal(readOrder(text), order, text);
  for (const text of ['鍵ってどこにあると思う？', 'こわいね', '隠れなくていいよ', '怪物が来てる', 'where should we hide', 'ありがとう'])
    assert.equal(readOrder(text), null, text);
});
test('indirect requests are followed only when it is calm', () => {
  const asks = {
    follow: ['一緒に行こうよ', 'そばにいて', '横にいてね', '置いていかないでね', 'こっちこっち！', 'ひとりにしないで', 'あんまり離れないでね'],
    wait: ['ちょっとそこにいてくれる？', '先に見てくるから動かずにいてね', '少し休憩してていいよ', 'ここで見張ってて', 'ここにいてね'],
    search: ['鍵どこかにあるはずだから見てきてくれない？', '引き出しを調べてほしいな', '鍵お願い', '引き出し見てくれない？', '鍵探すの手伝って', 'カギ頼む', '部屋を調べてくれる？'],
    open: ['次行こ次', '扉お願い', '早く先へ行こう', '次の部屋に行きたいな', '次の部屋に行こう'],
    hide: ['どこかに身を隠したほうがいいよ', 'クローゼットに入っといて']
  };
  for (const [order, texts] of Object.entries(asks))
    for (const text of texts) {
      assert.equal(readOrder(text, { calm: true }), order, text);
      assert.equal(readOrder(text), null, text);
    }
  const chat = ['こわいね', 'きみの名前は？', 'ありがとう', 'お腹すいた', '扉が大きいね', '鍵って重いの？', 'さっきは隠れるの早かったね', 'このホテル広いなあ',
    'やったね！', '待つのって退屈だよね', '疲れた', 'おはよう', '怪物こわすぎ', 'どこから来たの？', '鍵を見つけたね', '次の部屋こわそう', '部屋が暗いね', 'そばにいてくれてよかった',
    'クローゼットに入ったら暗かった', '先に行きたくない', 'この鍵を見てよかった', '隣の部屋はなに？'];
  for (const text of chat) assert.equal(readOrder(text, { calm: true }), null, text);
});

test('replies are limited to two short sentences without markup', () => {
  assert.equal(cleanReply('<think>考え中</think>うん、行こう。**大丈夫**だよ。三つ目。'), 'うん、行こう。 大丈夫 だよ。');
  assert.ok(cleanReply('あ'.repeat(500)).length <= 90);
  assert.equal(cleanReply('<think>途中'), '');
  assert.equal(cleanReply('いい感じですね！（笑顔）'), 'いい感じですね！');
});
test('deleting the model removes only its own files from the shared cache', async () => {
  const files = [`https://huggingface.co/${MODEL}/resolve/x/onnx/model.onnx`, 'https://huggingface.co/other/model/config.json'].map((url) => ({ url }));
  const cache = { keys: async () => [...files], delete: async (file) => files.splice(files.indexOf(file), 1).length > 0 };
  const storage = { has: async () => true, open: async () => cache };
  assert.equal(await deleteModel(storage), 1);
  assert.deepEqual(files.map(({ url }) => url), ['https://huggingface.co/other/model/config.json']);
  assert.equal(await deleteModel({ has: async () => false }), 0);
});

test('a stalled model load is retried once and then reported as failed', async () => {
  const workers = [];
  const states = [];
  const spawn = () => workers[workers.push({ terminate() { this.ended = true; }, postMessage() {} }) - 1];
  const brain = createBrain({ spawn, gpu: () => ({}), stalledMs: 20, onStatus: (state) => states.push(state) });
  const { error } = console;
  console.error = () => {};
  brain.start();
  for (let i = 0; i < 250 && !states.includes('failed'); i++) await new Promise((resolve) => setTimeout(resolve, 20));
  console.error = error;
  assert.equal(workers.length, 2);
  assert.ok(workers.every(({ ended }) => ended));
  assert.deepEqual(states, ['loading', 'failed']);
  brain.start();
  workers[2].onmessage({ data: { type: 'ready' } });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(brain.status(), 'ready');
});

test('both languages define the same texts', () => {
  assert.deepEqual(Object.keys(ja), Object.keys(en));
});

 test('switching models terminates the old worker and initializes the selected model', async () => {
  const workers=[];
  const brain=createBrain({gpu:()=>({}),spawn:()=>{const w={sent:[],postMessage(value){this.sent.push(value);},terminate(){this.ended=true;}};workers.push(w);return w;}});
  const other=Object.keys(MODEL_PROFILES).find(id=>id!==MODEL);
  try {
    brain.start();
    assert.deepEqual(workers[0].sent[0],{type:'initialize',modelId:MODEL});
    workers[0].onmessage({data:{type:'ready'}});
    const pending=brain.reply([]);
    assert.equal(brain.selectModel(other),true);
    assert.equal(await pending,'');
    assert.ok(workers[0].ended);
    assert.deepEqual(workers[1].sent[0],{type:'initialize',modelId:other});
    workers[0].onmessage({data:{type:'ready'}});
    assert.equal(brain.status(),'loading');
    workers[1].onmessage({data:{type:'ready'}});
    assert.equal(brain.status(),'ready');
    assert.equal(brain.selectModel('toString'),false);
    assert.equal(brain.selectModel(other),false);
  } finally {brain.stop();}
});
