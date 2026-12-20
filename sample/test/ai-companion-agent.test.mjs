import test from 'node:test';
import assert from 'node:assert/strict';
import {availableTools,toolPrompt,parseAgentOutput,executeTool} from '../plugins/ai-companion/agent-tools.js';
import {createActionPlan} from '../plugins/ai-companion/action-plan.js';
import {createFearFace,fearWeights,fearFace} from '../plugins/surprised/scared-face.js';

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
 const parts=new Set(['eyeWide','browSad','browUp','mouthO','mouthFrown']);
 const weights=fearWeights(parts,1,.4);
 assert.equal(weights.browSad,1);assert.equal(weights.browUp,undefined);
 assert.equal(weights.mouthO+weights.mouthFrown,1);
 assert.deepEqual(fearFace(parts,1,.4),{expression:undefined,face:weights});
 const nativeAndMorphs=new Set([...parts,'surprised']);
 assert.deepEqual(fearFace(nativeAndMorphs,1,0),{expression:undefined,face:fearWeights(nativeAndMorphs,1,0)});
 assert.deepEqual(fearFace(new Set(['surprised']),1,0),{expression:'surprised',face:{}});
 const animated=fearFace(new Set(['surprised','mouthOpen']),1,0);
 const inhale=fearFace(new Set(['surprised','mouthOpen']),1,.3125);
 assert.equal(animated.expression,undefined);
 assert.notEqual(animated.face.mouthOpen,inhale.face.mouthOpen);
 assert.deepEqual(fearFace(parts,0,0),{});
 const face=createFearFace(),calm=parts=>parts.eyeWide;
 const startled=calm(face.update(parts,1,.1).face);
 assert.ok(calm(face.update(parts,1,2).face)<startled);
 assert.equal(calm(face.update(parts,.9,2).face)>calm(fearWeights(parts,.9,2)),true);
});

test('native LFM calls and ordinary conversation do not require custom JSON',()=>{
 const raw='<|tool_call_start|>[wander(seconds=10)]<|tool_call_end|>少し歩いてくるね。';
 const call=parseAgentOutput(raw);
 assert.equal(call.tool,'wander');assert.equal(call.args.seconds,10);
 assert.equal(parseAgentOutput('[emote(name="wave")]').args.name,'wave');
 assert.equal(parseAgentOutput('[follow()]').tool,'follow');
 assert.equal(parseAgentOutput('[wander(seconds=10)] 少し歩くね').tool,'wander');
 assert.deepEqual(parseAgentOutput('こんにちは、今日は何して遊ぶ？'),{reply:'こんにちは、今日は何して遊ぶ？'});
 for(const raw of ['[wander(seconds=eval("1"))]','[wander(seconds=10,seconds=20)]','<|tool_call_start|>[wander()]'])assert.equal(parseAgentOutput(raw),null);
});

test('native and JSON plans keep the order of up to five validated calls',()=>{
 const parsed=parseAgentOutput('<|tool_call_start|>[sit(), wait(seconds=3), stand(), jump(count=2)]<|tool_call_end|>');
 assert.deepEqual(parsed.steps.map(s=>s.tool),['sit','wait','stand','jump']);
 assert.equal(parsed.steps[1].args.seconds,3);
 assert.deepEqual(parseAgentOutput('{"steps":[{"tool":"sit"},{"tool":"stand","args":{}}]}').steps.map(s=>s.tool),['sit','stand']);
 assert.equal(parseAgentOutput('[sit(),stand(),sit(),stand(),sit(),stand()]'),null);
 assert.equal(parseAgentOutput('[sit(),stand(),]'),null);
 assert.equal(parseAgentOutput('[sit(),jump(count=eval("2"))]'),null);
});
test('a plan waits for completion, stops on errors and rechecks availability',()=>{
 let remaining=2,allowed=true,valid=true,failures=0,completed=0,cancelled=0;
 const log=[];
 const registry=new Map([
  ['sit',{execute:()=>{log.push('sit');return {poll:dt=>(remaining-=dt)<=0?'done':'running',cancel:()=>cancelled++};}}],
  ['stand',{available:()=>allowed,execute:()=>{log.push('stand');return true;}}]
 ]);
 const plan=createActionPlan({registry,onFailure:()=>failures++,onComplete:()=>completed++});
 const offered=availableTools({entries:()=>[...registry.entries()]});
 const calls=[{tool:'sit',args:{}},{tool:'stand',args:{}}];
 assert.equal(plan.start(calls,offered,{valid:()=>valid}),true);
 plan.tick(0);plan.tick(1);assert.deepEqual(log,['sit']);
 plan.tick(1);assert.deepEqual(log,['sit','stand']);plan.tick(0);
 assert.equal(completed,1);assert.equal(plan.active(),false);
 remaining=2;plan.start(calls,offered,{valid:()=>valid});plan.tick(0);allowed=false;plan.tick(2);
 assert.equal(failures,1);assert.equal(plan.active(),false);
 allowed=true;remaining=2;plan.start(calls,offered,{valid:()=>valid});plan.tick(0);valid=false;plan.tick(1);
 assert.equal(cancelled,1);assert.equal(plan.active(),false);
 assert.equal(plan.start([{tool:'unknown',args:{}}],offered,{valid:()=>true}),false);
});
