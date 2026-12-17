import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationClock,simulationStep} from '../src/simulation-clock.js';
import {createRun} from '../sample/plugins/night-hotel/game.js';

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
