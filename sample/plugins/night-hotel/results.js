import { failureFrame } from './failure-sequence.js';
import { validStats, difficultyOf } from './game.js';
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
// Only persisted, untrusted history needs a shape check. Historical records must
// not be reinterpreted using today's checkpoints, room count or scoring rules.
export function validResult(r) {
  return Boolean(r && typeof r.id==='string' && r.id.length>0 &&
    Number.isSafeInteger(r.date) && r.date>0 && r.date<=8640000000000000 &&
    (r.ai===undefined||typeof r.ai==='boolean') &&
    (r.difficulty===undefined||typeof r.difficulty==='string') &&
    Number.isInteger(r.seed)&&r.seed>=0&&r.seed<=0xffffffff &&
    Number.isSafeInteger(r.start)&&r.start>=1 &&
    Number.isSafeInteger(r.end??30)&&(r.end??30)>=r.start &&
    ['complete','failed'].includes(resultOutcome(r)) &&
    Number.isSafeInteger(r.attempt)&&r.attempt>=0 &&
    (r.failure===undefined||Array.isArray(r.failure)&&r.failure.length===2&&
      Number.isSafeInteger(r.failure[0])&&r.failure[0]>=1&&typeof r.failure[1]==='string') &&
    validStats(r.stats)&&Number.isFinite(r.score)&&r.score>=0);
}
// ai: the AI companion took part, so the result is not compared with solo or human co-op runs.
export function createResult(s,id,date=Date.now(),{ai=false}={}) {
  if(!['complete','failed'].includes(s.phase)) return null;
  const end=s.phase==='complete'?ROOM_COUNT:s.room;
  return {id,date,seed:s.seed,difficulty:difficultyOf(s),start:s.start,end,outcome:s.phase,attempt:s.attempt,stats:[...s.stats],...(ai?{ai:true}:{}),...(s.phase==='failed'&&s.failure?{failure:[...s.failure]}:{}),score:scoreResult(s.start,s.stats,end,s.phase)};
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
  // Only called with a result produced from the accepted run state.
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
