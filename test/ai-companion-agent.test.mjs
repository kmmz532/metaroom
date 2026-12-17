import test from 'node:test';
import assert from 'node:assert/strict';
import {availableTools,toolPrompt,parseAgentOutput,executeTool} from '../sample/plugins/ai-companion/agent-tools.js';
import {fearWeights,companionFearFace} from '../sample/plugins/surprised/scared-face.js';

test('tool calls are validated again at execution',()=>{
 let allowed=true,calls=0;
 const registry=new Map([['wander',{description:'Walk nearby',available:()=>allowed,args:{seconds:{type:'integer',min:3,max:30,default:10}},execute:(args,{sender})=>{assert.equal(args.seconds,10);assert.equal(sender,'guest');calls++;return true;}}]]);
 const offered=availableTools({entries:()=>[...registry.entries()]});
 assert.ok(toolPrompt(offered).includes('wander'));
 const call=parseAgentOutput('{"tool":"wander","args":{}}');
 assert.equal(executeTool(registry,call,offered,{sender:'guest'}),true);
 for(const raw of ['{"tool":"wander","args":{"seconds":31}}','{"tool":"wander","args":{"x":1}}','{"tool":"unknown","args":{}}','{"tool":"wander","args":{"seconds":"10"}}','{"tool":"wander","args":{"__proto__":{}}}'])
  assert.equal(executeTool(registry,parseAgentOutput(raw),offered),null);
 allowed=false;assert.equal(executeTool(registry,call,offered),null);
 assert.equal(calls,1);
 assert.deepEqual(parseAgentOutput('{"reply":"こんにちは"}'),{reply:'こんにちは'});
 assert.equal(parseAgentOutput('hello {"tool":"wander"}'),null);
 assert.equal(parseAgentOutput('{"tool":"wander","reply":"done"}'),null);
});
test('AI fear uses the same worried brows and trembling mouth as the player',()=>{
 const parts=new Set(['eyeWide','browSad','browUp','mouthO','mouthFrown','surprised']);
 const weights=fearWeights(parts,1,.4);
 assert.equal(weights.browSad,1);assert.equal(weights.browUp,undefined);
 assert.equal(weights.mouthO+weights.mouthFrown,1);
 assert.deepEqual(companionFearFace(parts,1,.4),{expression:undefined,face:weights});
 assert.deepEqual(companionFearFace(new Set(['surprised']),1,0),{expression:'surprised',face:{}});
 assert.deepEqual(companionFearFace(parts,0,0),{});
});

test('native LFM calls and ordinary conversation do not require custom JSON',()=>{
 const raw='<|tool_call_start|>[wander(seconds=10)]<|tool_call_end|>少し歩いてくるね。';
 const call=parseAgentOutput(raw);
 assert.equal(call.tool,'wander');assert.equal(call.args.seconds,10);
 assert.equal(parseAgentOutput('[emote(name="wave")]').args.name,'wave');
 assert.equal(parseAgentOutput('[follow()]').tool,'follow');
 assert.equal(parseAgentOutput('[wander(seconds=10)] 少し歩くね').tool,'wander');
 assert.deepEqual(parseAgentOutput('こんにちは、今日は何して遊ぶ？'),{reply:'こんにちは、今日は何して遊ぶ？'});
 for(const raw of ['[wander(seconds=eval("1"))]','[wander(seconds=10),follow()]','[wander(seconds=10,seconds=20)]','<|tool_call_start|>[wander()]'])assert.equal(parseAgentOutput(raw),null);
});
