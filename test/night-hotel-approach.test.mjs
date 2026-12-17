import test from 'node:test';import assert from 'node:assert/strict';
import {clearApproach,resolvedApproach} from '../sample/plugins/night-hotel/interaction-assist.js';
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
