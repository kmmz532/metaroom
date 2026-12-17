import test from 'node:test';import assert from 'node:assert/strict';
import {clearApproach,resolvedApproach,directAssist,shortApproach} from '../sample/plugins/night-hotel/interaction-assist.js';
const wall={minX:-1,maxX:1,minZ:-.01,maxZ:.01};
test('automatic approaches cannot cross thin walls even over long segments',()=>{
 assert.equal(clearApproach({x:0,z:-2},{x:0,z:2},[wall]),false);
 assert.equal(clearApproach({x:2,z:-2},{x:2,z:2},[wall]),true);
 assert.equal(clearApproach({x:1.25,z:-2},{x:1.25,z:2},[wall]),true);
 assert.equal(clearApproach({x:1.24,z:-2},{x:1.24,z:2},[wall]),false);
 assert.equal(clearApproach({x:0,z:-1},{x:0,z:-.26},[wall]),true);
 assert.equal(clearApproach({x:0,z:0},{x:0,z:0},[wall]),false);
});
test('wardrobe approach reaches front but not through the back',()=>{
 const closet={minX:-.45,maxX:.45,minZ:-.68,maxZ:.68},front={x:.8,z:0};
 assert.equal(clearApproach({x:1.6,z:.3},front,[closet]),true);
 assert.equal(clearApproach({x:-1.6,z:0},front,[closet]),false);
 assert.equal(clearApproach({x:1.6,z:.3},front,[closet,{minX:1,maxX:1.1,minZ:-.5,maxZ:.5}]),false);
});
test('door approach checks ordinary collision resolution without moving the actor',()=>{
 const at={x:0,y:0,z:0},to={x:2,z:0};
 const resolve=p=>{if(p.x>.7&&p.x<1.2)p.x=.7;};
 assert.equal(resolvedApproach(at,to,resolve),false);
 assert.equal(resolvedApproach(at,{x:.5,z:0},resolve),true);
 assert.deepEqual(at,{x:0,y:0,z:0});
});

test('automatic alignment only covers a short distance',()=>{
 const from={x:0,z:0};
 assert.equal(shortApproach(from,{x:.85,z:0}),true);
 assert.equal(shortApproach(from,{x:.8,z:.8}),false);
 assert.equal(shortApproach(from,{x:1.1,z:0},1.15),true);
 assert.equal(shortApproach(from,{x:1.16,z:0},1.15),false);
});
test('furniture assistance cancels instead of steering around an obstacle',()=>{
 const assist={},target={x:1,z:0};
 assert.equal(directAssist(assist,{x:0,z:0},target,0),true);
 assert.equal(directAssist(assist,{x:.2,z:.02},target,200),true);
 assert.equal(directAssist(assist,{x:.3,z:.09},target,300),false);
});
test('a blocked assist stops rather than repeatedly pushing against a collider',()=>{
 const assist={},target={x:1,z:0};
 assert.equal(directAssist(assist,{x:0,z:0},target,0),true);
 assert.equal(directAssist(assist,{x:.01,z:0},target,400),true);
 assert.equal(directAssist(assist,{x:.01,z:0},target,501),false);
});
test('steady slow movement keeps assistance active and supports diagonal paths',()=>{
 const assist={},target={x:1,z:1};
 for(let i=0;i<=10;i++)assert.equal(directAssist(assist,{x:i*.04,z:i*.04},target,i*300),true);
});
