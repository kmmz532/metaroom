import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanReachMotion,unlockInsertion,unlockTwist,reachTime,UNLOCK_CONTACT} from '../sample/plugins/night-hotel/interaction-motion.js';
test('unlock parameters are validated without accepting arbitrary remote coordinates',()=>{
 assert.deepEqual(cleanReachMotion({mode:'unlock',prop:'K',normal:[0,0,-1]}),{mode:'unlock',prop:'K',normal:[0,0,-1]});
 assert.deepEqual(cleanReachMotion({mode:'pickup',prop:'K'}),{mode:'pickup',prop:''});
 for(const p of [{mode:'unlock',prop:'X',normal:[0,0,1]},{mode:'unlock',prop:'P',normal:[0,0,0]},{mode:'unlock',prop:'K',normal:[1,2,3]},{mode:'unlock',prop:'K',normal:[0,Infinity,0]},{mode:'other'}])assert.equal(cleanReachMotion(p),null);
});
test('local and remote contact curves agree and remain bounded',()=>{
 assert.equal(unlockInsertion(0),0);assert.equal(unlockInsertion(UNLOCK_CONTACT),.018);
 assert.equal(unlockTwist(0),0);assert.equal(unlockTwist(UNLOCK_CONTACT),Math.PI/2);
 assert.ok(Math.abs(reachTime({t:.3},.2)-.5)<1e-9);
 assert.equal(reachTime({t:.9},10),1.1);
});
