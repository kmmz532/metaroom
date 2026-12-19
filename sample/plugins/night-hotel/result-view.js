import { bestResult, formatDuration, resultOutcome, clearedRooms } from './results.js';
import { resultActions, resultBody } from './api/views.js';
import { difficultyOf } from './game.js';
import { doorNumber } from '../../rooms/night-hotel/room-plan.js';
function el(tag,text,className){
  const n=document.createElement(tag);
  if(text!==undefined)n.textContent=text;
  if(className)n.className=className;
  return n;
}
export function resultView(r,rows,t,saved,actions=null){
  const failed=resultOutcome(r)==='failed',end=r.end??30;
  const details=[['rooms',clearedRooms(r)]];
  if(r.start!==1)details.unshift(['start',doorNumber(r.start)]);
  for(const [key,value] of [['keys',r.stats[1]],['sideKeys',r.stats[2]],['encounters',r.stats[3]],['picks',r.stats[4]]])if(value>0)details.push([key,value]);
  if(r.ai)details.push(['ai',t('hotel.result.aiJoined')]);
  else if(r.stats[5]>1)details.push(['party',r.stats[5]]);
  const best=bestResult(rows,r);
  if(best)details.push(['best',best.score.toLocaleString()]);
  let cause='';
  if(failed&&r.failure){
    const [room,reason]=r.failure,text=t('hotel.result.cause.'+reason);
    cause=room===end?text:doorNumber(room)+' · '+text;
  }
  const body=resultBody({
    lead:t('hotel.result.reached'),title:doorNumber(end),cause,
    metrics:[[t('hotel.result.time'),formatDuration(r.stats[0])],[t('hotel.result.score'),r.score.toLocaleString()]],
    details:[[t('hotel.difficulty'),t('hotel.difficulty.'+difficultyOf(r))],...details.map(([key,value])=>[t('hotel.result.'+key),value])],
    // Saving is silent on success. Only an actionable exception is shown.
    note:saved?'':t('hotel.result.unsaved')
  });
  appendResultActions(body,t,failed,actions);
  return body;
}
export function unavailableResultView(t,failed,actions){
  const body=el('div',undefined,'night-hotel-result');
  body.append(el('p',t('hotel.result.unsaved'),'night-hotel-result-note'));
  appendResultActions(body,t,failed,actions);
  return body;
}
function appendResultActions(body,t,failed,actions){
  if(!actions)return;
  body.append(resultActions([
    ...(actions.retry?[{label:t('hotel.result.retryFrom')+' '+doorNumber(actions.checkpoint),run:actions.retry,primary:true}]:[]),
    {label:t('hotel.result.lobby'),run:actions.leave}
  ],failed&&!actions.retry?t('hotel.result.hostRetry'):''));
}
export function historyView(rows,t,onSelect){
  const body=el('div',undefined,'night-hotel-history');
  if(!rows.length)body.append(el('p',t('hotel.result.empty')));
  for(const r of rows){
    const b=el('button',undefined,'btn night-hotel-history-row');b.type='button';
    const label=el('span',doorNumber(r.start)+' → '+doorNumber(r.end??30));
    label.append(el('small',t(resultOutcome(r)==='failed'?'hotel.result.failed':'hotel.result.clear')+' · '+t('hotel.difficulty.'+difficultyOf(r))+' · '+new Date(r.date).toLocaleString()));
    const value=el('span',r.score.toLocaleString());value.append(el('small',formatDuration(r.stats[0])));
    b.append(label,value);b.addEventListener('click',()=>onSelect(r));body.append(b);
  }
  return body;
}
