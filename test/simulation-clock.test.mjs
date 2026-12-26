import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationClock,simulationStep} from '../src/simulation-clock.js';
import {createRun} from '../extrapack/src/plugins/night-hotel/game.js';

test('simulation ticks independently of render frames, including hidden windows',()=>{
 let now=0,hidden=false,next=null,delay=0,calls=0;
 const run=createRun(42,'host');
 assert.equal(run.act('host','door'),true);
 const clock=createSimulationClock((dt,{elapsed})=>{calls++;run.tick(dt,{elapsed});},{
  now:()=>now,hidden:()=>hidden,schedule:(fn,ms)=>{assert.equal(next,null);next=fn;delay=ms;return fn;},
  cancel:()=>{next=null;}
 });
 const advance=ms=>{now+=ms;const fn=next;next=null;assert.ok(fn);fn();};
 clock.start();clock.start();assert.equal(delay,33);
 for(let i=0;i<3;i++)advance(33);
 hidden=true;advance(33);assert.equal(delay,100);
 for(let i=0;i<10;i++)advance(100);
 assert.equal(run.state.room,2);
 assert.equal(calls,14);
 clock.stop();assert.equal(next,null);assert.equal(clock.running,false);
});
test('ordinary browser timer delays advance by measured time, but suspension does not cause instant defeat',()=>{
 assert.deepEqual(simulationStep(100,1100),{dt:1,elapsed:1,interrupted:false});
 assert.deepEqual(simulationStep(100,60_100),{dt:0,elapsed:0,interrupted:true});
 assert.deepEqual(simulationStep(100,50),{dt:0,elapsed:0,interrupted:false});
 assert.equal(simulationStep(0,1500).dt,1.1);
});
test('simulation clock recovers after a callback throws, and starts cleanly after stop',()=>{
 let now=0,callback=null,errors=0,calls=0;
 const clock=createSimulationClock((dt)=>{calls++;assert.ok(dt<.2);if(calls===1)throw Error('test');},{
  now:()=>now,hidden:()=>false,schedule:fn=>{callback=fn;return 1;},cancel:()=>{callback=null;},onError:()=>errors++
 });
 clock.start();now=33;callback();assert.equal(errors,1);
 now=66;callback();clock.stop();now=60_000;clock.start();now+=33;callback();
 assert.equal(calls,3);assert.equal(errors,1);clock.stop();
});

test('visibility wake replaces a throttled timer and never counts an interval twice',()=>{
 let now=0,hidden=true,next=null,delay=0;
 const samples=[];
 const clock=createSimulationClock((dt,info)=>samples.push({dt,...info}),{
  now:()=>now,hidden:()=>hidden,
  schedule:(fn,ms)=>{assert.equal(next,null);next=fn;delay=ms;return fn;},
  cancel:()=>{next=null;}
 });
 clock.start();assert.equal(delay,100);
 const stale=next;now=1000;hidden=false;clock.wake();
 assert.equal(delay,33);assert.equal(samples.length,1);
 assert.equal(samples[0].dt,1);assert.equal(samples[0].woke,true);
 stale();assert.equal(samples.length,1);
 now=1033;const fresh=next;next=null;fresh();
 assert.equal(samples[1].dt,.033);assert.equal(samples[1].woke,false);
 now=30_000;clock.wake();
 assert.equal(samples[2].interrupted,true);assert.equal(samples[2].dt,0);
 clock.stop();clock.wake();assert.equal(next,null);assert.equal(samples.length,3);
});
