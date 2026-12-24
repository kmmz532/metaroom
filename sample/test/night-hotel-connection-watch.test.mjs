import test from 'node:test';
import assert from 'node:assert/strict';
import {createHostWatch} from '../plugins/night-hotel/api/index.js';

test('a throttled but connected host keeps an established run, shown as delayed until it answers',()=>{
 const watch=createHostWatch(),options={connected:true,established:true};
 assert.equal(watch.tick(2,options),null);
 assert.equal(watch.delayed,false);
 for(let i=0;i<20;i++)assert.equal(watch.tick(3,options),null);
 assert.equal(watch.delayed,true);
 watch.reset();
 assert.equal(watch.delayed,false);
});
test('disconnected peers and unanswered initial joins still time out',()=>{
 const watch=createHostWatch();
 assert.equal(watch.tick(7,{connected:false,established:true}),null);
 assert.equal(watch.tick(1,{connected:false,established:true}),'leave');
 watch.reset();
 assert.equal(watch.tick(14,{connected:true,established:false}),null);
 assert.equal(watch.tick(1,{connected:true,established:false}),'leave');
});
