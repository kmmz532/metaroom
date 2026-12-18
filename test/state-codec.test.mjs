import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../src/multiplayer/state-codec.js',import.meta.url),'utf8');
const {encodeState,decodeState,PROTOCOL_VERSION}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const frame={seq:42,time:123456,id:'peer',p:[-1.234,2.345,3.456,1.25],pose:[0,1,.5,0,1,0,0,123.5],action:{id:'wave',t:.5,hands:{left:[.5,.7,0]}}};
test('semantic round trip',()=>assert.deepEqual(decodeState(encodeState(frame)),{type:'state',...frame}));
test('minimal frame',()=>{const b=encodeState({seq:0,p:[0,0,0,0]});assert.equal(b.byteLength,47);assert.equal(decodeState(b).pose,null);});
test('truncated and wrong version',()=>{const b=encodeState(frame);assert.equal(decodeState(b.slice(0,-1)),null);new Uint8Array(b)[2]=PROTOCOL_VERSION+1;assert.equal(decodeState(b),null);});
test('invalid input',()=>{assert.equal(encodeState({...frame,p:[NaN,0,0,0]}),null);assert.equal(encodeState({...frame,pose:[2,0,0,0,0,0,0,0]}),null);assert.equal(encodeState({...frame,action:{id:'x'.repeat(2049)}}),null);});

test('large worlds retain millimetre precision without inflating small packets',()=>{
 const p=[140.123,1.234,-612.345,1.25],wide=encodeState({...frame,p}),small=encodeState(frame);
 assert.equal(wide.byteLength,small.byteLength+6);assert.deepEqual(decodeState(wide).p,p);
 assert.equal(decodeState(encodeState({seq:0,p:[2048,0,-2048,0]})).pose,null);
 assert.equal(encodeState({...frame,p:[2048.001,0,0,0]}),null);
 assert.equal(decodeState(wide.slice(0,-1)),null);
 new DataView(wide).setInt32(15,2048001,true);assert.equal(decodeState(wide),null);
});
