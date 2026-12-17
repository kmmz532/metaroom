import test from 'node:test';
import assert from 'node:assert/strict';
import {createHostWatch} from '../sample/plugins/night-hotel/connection-watch.js';

test('throttled connected host keeps an established run and retries at bounded intervals',()=>{
 const watch=createHostWatch(),options={connected:true,established:true};
 assert.equal(watch.tick(2,options),null);
 assert.equal(watch.delayed,false);
 assert.equal(watch.tick(1,options),'sync');
 assert.equal(watch.delayed,true);
 for(let i=0;i<20;i++){
  assert.equal(watch.tick(2,options),null);
  assert.equal(watch.tick(1,options),'sync');
 }
 watch.reset();
 assert.equal(watch.delayed,false);
 assert.equal(watch.tick(.1,options),null);
});
test('visibility wake requests fresh state immediately and a successful snapshot resets the clock',()=>{
 const watch=createHostWatch(),options={connected:true,established:true};
 assert.equal(watch.tick(0,{...options,woke:true}),'sync');
 assert.equal(watch.tick(2,options),null);
 watch.reset();
 assert.equal(watch.tick(2,options),null);
 assert.equal(watch.tick(1,options),'sync');
});
test('disconnected peers and unanswered initial joins still time out',()=>{
 const watch=createHostWatch();
 assert.equal(watch.tick(7,{connected:false,established:true}),null);
 assert.equal(watch.tick(1,{connected:false,established:true}),'leave');
 watch.reset();
 assert.equal(watch.tick(14,{connected:true,established:false}),null);
 assert.equal(watch.tick(1,{connected:true,established:false}),'leave');
});
