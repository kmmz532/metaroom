import { failureFrame } from './failure-sequence.js';
import { validStats, validFailure, firstRoom, difficultyOf, validDifficulty, checkpointsFor } from './game.js';
import { ROOM_COUNT } from '../../rooms/night-hotel/room-plan.js';
const KEY = 'metaroom.night-hotel.results.v1';
export const HISTORY_LIMIT = 50;
export const resultOutcome=r=>r.outcome??'complete';
export const clearedRooms=r=>Math.max(0,(r.end??30)-r.start+(resultOutcome(r)==='complete'?1:0));
export function scoreResult(start,stats,end=ROOM_COUNT,outcome='complete') {
  const [ms,keys,sideKeys,encounters]=stats;
  const rooms=clearedRooms({start,end,outcome});
  return rooms*100+encounters*150+(keys+sideKeys)*50+Math.max(0,rooms*30-Math.floor(ms/1000));
}
export function validResult(r) {
  return Boolean(r && typeof r.id==='string' && r.id.length>0 && r.id.length<=100 && Number.isSafeInteger(r.date) && r.date>0 && r.date<=8640000000000000 &&
    (r.ai===undefined||r.ai===true) && (r.difficulty===undefined||validDifficulty(r.difficulty)) && Number.isInteger(r.seed)&&r.seed>=0&&r.seed<=0xffffffff && [1,...checkpointsFor(difficultyOf(r))].includes(r.start) && (resultOutcome(r)==='complete'?[30,ROOM_COUNT].includes(r.end??30):resultOutcome(r)==='failed'&&Number.isInteger(r.end)&&r.end>=1&&r.end<=ROOM_COUNT) && r.start<=(r.end??30) && Number.isSafeInteger(r.attempt)&&r.attempt>=0 &&
    (r.failure===undefined||resultOutcome(r)==='failed'&&validFailure(r.failure,firstRoom(r.end),r.end))&&validStats(r.stats)&&r.score===scoreResult(r.start,r.stats,r.end??30,resultOutcome(r)));
}
// ai: the AI companion took part, so the result is not compared with solo or human co-op runs.
export function createResult(s,id,date=Date.now(),{ai=false}={}) {
  if(!['complete','failed'].includes(s.phase)||!validStats(s.stats)) return null;
  const end=s.phase==='complete'?ROOM_COUNT:s.room;
  const r={id,date,seed:s.seed,difficulty:difficultyOf(s),start:s.start,end,outcome:s.phase,attempt:s.attempt,stats:[...s.stats],...(ai?{ai:true}:{}),...(s.phase==='failed'&&s.failure?{failure:[...s.failure]}:{}),score:scoreResult(s.start,s.stats,end,s.phase)};
  return validResult(r)?r:null;
}
export function loadResults(storage) {
  try {
    const data=JSON.parse(storage.getItem(KEY)||'[]');
    if(!Array.isArray(data))return [];
    const seen=new Set();
    return data.filter(r=>validResult(r)&&!seen.has(r.id)&&seen.add(r.id)).sort((a,b)=>b.date-a.date).slice(0,HISTORY_LIMIT);
  }catch{return [];}
}
export function storeResult(storage,result) {
  if(!validResult(result))return false;
  try{
    const rows=loadResults(storage);
    if(rows.some(r=>r.id===result.id))return true;
    storage.setItem(KEY,JSON.stringify([result,...rows].sort((a,b)=>b.date-a.date).slice(0,HISTORY_LIMIT)));
    return true;
  }catch{return false;}
}
export const resultMode=r=>r.ai?'ai':r.stats[5]>1?'coop':'solo';
export function bestResult(rows,r){
  if(resultOutcome(r)!=='complete')return null;
  return rows.filter(a=>resultOutcome(a)==='complete'&&difficultyOf(a)===difficultyOf(r)&&a.start===r.start&&(a.end??30)===(r.end??30)&&resultMode(a)===resultMode(r)).sort((a,b)=>b.score-a.score||a.stats[0]-b.stats[0])[0]??null;
}
export function formatDuration(ms){
  const s=Math.floor(ms/1000);
  return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')+'.'+Math.floor(ms%1000/100);
}

// A result may be dismissed and reopened, but never starts another attempt.
export function resultReady(phase,attackTime,reducedMotion=false){
 return phase==='complete'||phase==='failed'&&failureFrame(attackTime,reducedMotion).ready;
}
