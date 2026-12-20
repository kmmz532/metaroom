import test from 'node:test';
import assert from 'node:assert/strict';
import surprised,{surpriseMode,surpriseWeights} from '../plugins/surprised/index.js';
import {collectExpressions,getActiveExpression,getLocalExpressionInput,setCustomExpression} from '@metaroom/avatar/avatar-expression-state.js';
import {createPluginHost} from '../../src/plugins.js';

test('surprise prefers animated mouth morphs, then a native preset or individual morphs',()=>{
 const parts=new Set(['eyeWide','browUp','mouthO','mouthFrown']);
 assert.equal(surpriseMode(parts,true),'custom');
 assert.equal(surpriseMode(parts,false),'custom');
 assert.equal(surpriseMode(new Set(['mouthOpen']),true),'custom');
 assert.equal(surpriseMode(new Set(['mouthOpen']),false),'custom');
 assert.equal(surpriseMode(new Set(),true),'native');
 assert.equal(surpriseMode(new Set(),false),null);
 assert.equal(surpriseMode(new Set(['browSad']),false),'custom');
 const a=surpriseWeights(parts,0,true),b=surpriseWeights(parts,.13,true);
 assert.equal(a.eyeWide,1);assert.equal(a.browUp,1);
 assert.ok(a.mouthO>0&&a.mouthO+a.mouthFrown===1);
 assert.notEqual(a.mouthO,b.mouthO);
 assert.ok(surpriseWeights(new Set(['mouthOpen'])).mouthOpen>0);
});
test('surprised menu applies facial weights and gentle gaze even with reduced motion',()=>{
 const original=globalThis.matchMedia;
 globalThis.matchMedia=()=>({matches:true});
 try{
  collectExpressions({}, {expressionManager:{getExpression:name=>['eyeWide','browUp','browSad','oh','mouthFrown'].includes(name)?{}:null}});
  setCustomExpression({});
  const host=createPluginHost();
  surprised({player:{controller:{eyes:{time:0}}}}).setup({hooks:host.hooks,menu:host.menu,t:x=>x});
  const items=host.menu.list('expression').flatMap(factory=>factory());
  assert.equal(items.length,1);
  items[0].run();
  assert.equal(getActiveExpression(),'custom');
  assert.equal(getLocalExpressionInput().face.eyeWide,1);
  assert.equal(getLocalExpressionInput().face.browSad,1);
  assert.equal(getLocalExpressionInput().face.browUp??0,0);
  const mouth=getLocalExpressionInput().face.mouthO;
  host.hooks.emit('player:update',.13);
  assert.notEqual(getLocalExpressionInput().face.mouthO,mouth);
  assert.ok(host.hooks.applyFilters('player:pose-context',{}).anxiousGaze>0);
  items[0].run();
  assert.equal(getActiveExpression(),null);
 }finally{globalThis.matchMedia=original;collectExpressions(null,null);}
});

test('worried brows are not mixed with raised brows',()=>{
 const both=surpriseWeights(new Set(['browSad','browUp']));
 assert.deepEqual(both,{browSad:1});
 assert.deepEqual(surpriseWeights(new Set(['browSad'])),{browSad:1});
 assert.deepEqual(surpriseWeights(new Set(['browUp'])),{browUp:1});
});
