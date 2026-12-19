import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, difficultyOf, validSnapshot, warningTime, searchHintDelay, hasRoomBit, checkpoint, checkpointsFor } from '../plugins/night-hotel/game.js';
import { roomPositions } from '../rooms/night-hotel/room-plan.js';
import {loadCheckpoints, saveCheckpoint} from '../plugins/night-hotel/save.js';
import {createResult, bestResult} from '../plugins/night-hotel/results.js';
import {threatWarningLight, threatWarningSound} from '../plugins/night-hotel/api/sound.js';

test('difficulty changes only at reception and is shared in snapshots',()=>{
 const run=createRun(42,'host');
 assert.ok(run.join('guest'));
 assert.equal(difficultyOf(run.snapshot()),'classic');
 assert.equal(warningTime(run.state),7);
 assert.equal(run.setDifficulty('hard'),true);
 assert.equal(run.setDifficulty('unknown'),false);
 assert.equal(difficultyOf(run.snapshot()),'hard');
 assert.ok(validSnapshot(run.snapshot()));
 assert.equal(validSnapshot({...run.snapshot(),difficulty:'unknown'}),false);
 assert.equal(warningTime(run.state),5);
 assert.equal(warningTime({...run.state,pass:1}),2.5);
 run.state.room=2;
 assert.equal(run.setDifficulty('classic'),false);
});
test('wrong doors have difficulty-specific consequences only at real decoy slots',()=>{
 let seed=0,index=-1;
 for(;seed<100;seed++){
  index=roomPositions(seed).findIndex((p,i)=>i>=3&&i<29&&p.decoyX!==null);
  if(index>=0)break;
 }
 assert.ok(index>=0);
 const classic=createRun(seed,'host'),hard=createRun(seed,'host',1,0,'hard',()=>.9);
 assert.equal(hard.act('host','wrong-door',0),false);
 for(const run of [classic,hard])Object.assign(run.state,{room:index+1,phase:'safe',history:'0'.repeat(index)});
 assert.equal(classic.act('host','wrong-door',0),false);
 assert.equal(hard.act('outsider','wrong-door',0),false);
 assert.equal(hard.act('host','wrong-door',99),false);
 assert.equal(hard.act('host','wrong-door',0),true);
 assert.equal(hasRoomBit(hard.state.broken,index+1),true);
 assert.equal(hard.act('host','wrong-door',0),true);
 const waiting=createRun(seed,'host',1,0,'hard',()=>.9);
 Object.assign(waiting.state,{room:index+1,phase:'waiting',time:8,history:'0'.repeat(index)});
 assert.equal(waiting.act('host','wrong-door',0),true);
 assert.equal(waiting.state.time,1.5);
 assert.equal(waiting.act('host','wrong-door',0),true);
 const frightened=createRun(seed,'host',1,0,'hard',()=>.4);
 Object.assign(frightened.state,{room:index+1,phase:'safe',history:'0'.repeat(index)});
 assert.equal(frightened.act('host','wrong-door',0),'fright');
 assert.equal(hasRoomBit(frightened.state.broken,index+1),false);
});
test('checkpoints and best records are separated by difficulty',()=>{
 const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 assert.ok(saveCheckpoint(storage,11,123));
 assert.equal(saveCheckpoint(storage,11,456,'hard'),false);
 assert.ok(saveCheckpoint(storage,25,456,'hard'));
 assert.equal(saveCheckpoint(storage,25,789),false);
 assert.deepEqual(loadCheckpoints(storage),{11:123});
 assert.deepEqual(loadCheckpoints(storage,'hard'),{25:456});
 const s={phase:'complete',seed:42,start:1,attempt:0,stats:[1000,0,0,0,0,1]};
 const classic=createResult(s,'classic',1),hard=createResult({...s,difficulty:'hard'},'hard',2);
 assert.equal(bestResult([classic],hard),null);
 assert.equal(bestResult([classic,hard],hard).id,'hard');
});
test('warning cues distinguish threats and avoid light modulation with reduced motion',()=>{
 assert.notEqual(threatWarningSound('rush'),threatWarningSound('echo'));
 assert.notEqual(threatWarningSound('echo'),threatWarningSound('hush'));
 assert.equal(threatWarningLight('hush',0),threatWarningLight('hush',.35));
 assert.notEqual(threatWarningLight('echo',0),threatWarningLight('echo',.35));
 for(const kind of ['rush','echo','hush'])assert.equal(threatWarningLight(kind,0,true),threatWarningLight(kind,.35,true));
});

test('hard mode delays search assistance without removing it',()=>{
 assert.equal(searchHintDelay({difficulty:'classic'}),60);
 assert.equal(searchHintDelay({difficulty:'hard'}),90);
 assert.equal(searchHintDelay({}),60);
});

test('hard mode resumes only at room 001 or 025',()=>{
 assert.deepEqual(checkpointsFor('hard'),[25]);
 for(let room=1;room<=50;room++)assert.equal(checkpoint(room,'hard'),room<25?1:25);
 assert.equal(checkpoint(34),30);
 assert.ok(validSnapshot(createRun(42,'host',25,1,'hard').snapshot()));
 assert.equal(validSnapshot(createRun(42,'host',11,1,'hard').snapshot()),false);
});

test('hard checkpoint results survive successive retries from room 25', () => {
 const s={phase:'failed',seed:42,difficulty:'hard',start:25,room:27,attempt:1,stats:[1000,0,0,0,0,1],failure:[27,'rush']};
 for(let attempt=1;attempt<=3;attempt++){
  const r=createResult({...s,attempt},'retry-'+attempt,attempt);
  assert.ok(r);
  assert.equal(r.start,25);
  assert.equal(r.attempt,attempt);
 }
 // Result creation is not a second game-rule validator.
 assert.equal(createResult({...s,difficulty:'classic'},'historical',1).start,25);
});
