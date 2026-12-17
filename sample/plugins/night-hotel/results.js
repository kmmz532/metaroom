import { ROOM_COUNT, validStats, CHECKPOINTS } from './game.js';
const KEY = 'metaroom.night-hotel.results.v1';
export const HISTORY_LIMIT = 50;
export function scoreResult(start,stats,end=ROOM_COUNT) {
  const [ms,keys,sideKeys,encounters]=stats;
  const rooms=end-start+1;
  return rooms*100+encounters*150+(keys+sideKeys)*50+Math.max(0,rooms*30-Math.floor(ms/1000));
}
export function validResult(r) {
  return Boolean(r && typeof r.id==='string' && r.id.length>0 && r.id.length<=100 && Number.isSafeInteger(r.date) && r.date>0 && r.date<=8640000000000000 &&
    Number.isInteger(r.seed)&&r.seed>=0&&r.seed<=0xffffffff && [1,...CHECKPOINTS].includes(r.start) && [30,ROOM_COUNT].includes(r.end??30) && r.start<=(r.end??30) && Number.isSafeInteger(r.attempt)&&r.attempt>=0 &&
    validStats(r.stats)&&r.score===scoreResult(r.start,r.stats,r.end??30));
}
export function createResult(s,id,date=Date.now()) {
  if(s.phase!=='complete'||!validStats(s.stats)) return null;
  const r={id,date,seed:s.seed,start:s.start,end:ROOM_COUNT,attempt:s.attempt,stats:[...s.stats],score:scoreResult(s.start,s.stats)};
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
export const resultMode=r=>r.stats[5]>1?'coop':'solo';
export function bestResult(rows,r){
  return rows.filter(a=>a.start===r.start&&(a.end??30)===(r.end??30)&&resultMode(a)===resultMode(r)).sort((a,b)=>b.score-a.score||a.stats[0]-b.stats[0])[0]??null;
}
export function formatDuration(ms){
  const s=Math.floor(ms/1000);
  return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')+'.'+Math.floor(ms%1000/100);
}
