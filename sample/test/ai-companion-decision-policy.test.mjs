import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionBudget, decisionContextRejection } from '../plugins/ai-companion/decision-policy.js';
import { allowedActions, decisionMessages, parseDecision } from '../plugins/ai-companion/decision.js';
import { createBrain } from '../plugins/ai-companion/brain.js';

test('autonomous reasoning is independent and danger always uses a fast bounded decision', () => {
  assert.deepEqual(decisionBudget('fast','free',true,false), { reasoning:false,maxNewTokens:24,timeoutMs:10000,retry:false });
  assert.equal(decisionBudget('bounded','free',true,false).maxNewTokens,96);
  assert.equal(decisionBudget('deep','free',true,false).maxNewTokens,384);
  assert.equal(decisionBudget('deep','free',false,false).reasoning,false);
  for (const policy of ['fast','bounded','deep']) {
    const budget=decisionBudget(policy,'free',true,true);
    assert.equal(budget.reasoning,false);
    assert.equal(budget.timeoutMs,5000);
    assert.equal(budget.retry,false);
  }
  assert.equal(decisionBudget('fast','choice',true,false).maxNewTokens,8);
  assert.equal(decisionBudget('deep','json',true,true).maxNewTokens,24);
});

const request={id:2,run:'run',room:5,createdAt:1000,facts:{keyFound:false,solo:false}};
const current={run:'run',room:5,revision:2,auto:true,order:'follow',danger:false,solo:false,keyFound:false};
test('a pending decision is valid only until a meaningful game state change or expiry', () => {
  assert.equal(decisionContextRejection(request,current,3000),null);
  for (const [patch,reason] of [
    [{room:6},'room-changed'], [{run:'other'},'run-changed'], [{revision:3},'superseded'],
    [{danger:true},'danger-changed'], [{keyFound:true},'key-state-changed'], [{order:'wait'},'order-changed'],
    [{opening:true},'door-opening'], [{solo:true},'companion-changed'], [{auto:false},'auto-disabled'],
    [{chase:true},'chase-started'], [{down:true},'not-playing'], [{terminal:true},'not-playing'], [{hidden:true},'already-hidden']
  ]) assert.equal(decisionContextRejection(request,{...current,...patch},3000),reason);
  assert.equal(decisionContextRejection(request,current,6000,true),'queue-expired');
  assert.equal(decisionContextRejection(request,current,46000),'snapshot-expired');
  const danger={...request,facts:{danger:true,shelters:[{id:1}]}};
  assert.equal(decisionContextRejection(danger,{...current,danger:true},3999,true),null);
  assert.equal(decisionContextRejection(danger,{...current,danger:true},4000,true),'queue-expired');
  assert.equal(decisionContextRejection(danger,{...current,danger:true},9000),'snapshot-expired');
});

test('a solo decision does not offer or parse follow and observes its own goal', () => {
  const facts={solo:true,goal:'advance safely alone',doors:[{id:'C'}],distanceToFriend:null};
  assert.deepEqual(allowedActions(facts),['search','rest','inspect-c']);
  assert.equal(parseDecision('follow',facts),null);
  assert.equal(parseDecision('search',facts),'search');
  const input=JSON.parse(decisionMessages(facts)[1].content);
  assert.equal(input.perception.solo,true);
  assert.equal(input.goal,'advance safely alone');
  assert.equal(input.perception.distanceToFriend,null);
});

test('cancelling an obsolete generation does not restart the worker or consume the next reply', async () => {
  const worker={sent:[],postMessage(message){this.sent.push(message);},terminate(){this.ended=true;}};
  const brain=createBrain({spawn:()=>worker,gpu:()=>({})});
  try {
    brain.start();
    worker.onmessage({data:{type:'ready'}});
    const first=brain.reply([],{maxNewTokens:24});
    const firstId=worker.sent.at(-1).id;
    brain.cancel();
    assert.equal(await first,'');
    assert.deepEqual(worker.sent.at(-1),{type:'cancel',id:firstId});
    assert.equal(brain.status(),'ready');
    assert.equal(worker.ended,undefined);
    const second=brain.reply([]);
    const secondId=worker.sent.at(-1).id;
    worker.onmessage({data:{type:'reply',id:firstId,text:'rest'}});
    assert.equal(brain.inferring(),true);
    worker.onmessage({data:{type:'reply',id:secondId,text:'search'}});
    assert.equal(await second,'search');
  } finally {brain.stop();}
});
