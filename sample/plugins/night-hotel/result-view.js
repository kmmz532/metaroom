import { bestResult, formatDuration, resultOutcome, clearedRooms } from './results.js';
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
  const body=el('div',undefined,'night-hotel-result');
  const summary=el('div',undefined,'night-hotel-result-summary');
  summary.append(el('small',t('hotel.result.reached')),el('strong',doorNumber(end)));
  if(failed&&r.failure){
    const [room,cause]=r.failure;
    const text=t('hotel.result.cause.'+cause);
    summary.append(el('p',room===end?text:doorNumber(room)+' · '+text));
  }
  body.append(summary);
  const metrics=el('div',undefined,'night-hotel-result-metrics');
  for(const [key,value] of [['time',formatDuration(r.stats[0])],['score',r.score.toLocaleString()]]){
    const cell=el('div');cell.append(el('small',t('hotel.result.'+key)),el('strong',value));metrics.append(cell);
  }
  body.append(metrics);
  const list=el('dl',undefined,'night-hotel-result-details');
  const details=[['rooms',clearedRooms(r)]];
  list.append(el('dt',t('hotel.difficulty')),el('dd',t('hotel.difficulty.'+difficultyOf(r))));
  if(r.start!==1)details.unshift(['start',doorNumber(r.start)]);
  for(const [key,value] of [['keys',r.stats[1]],['sideKeys',r.stats[2]],['encounters',r.stats[3]],['picks',r.stats[4]]])if(value>0)details.push([key,value]);
  if(r.ai)details.push(['ai',t('hotel.result.aiJoined')]);
  else if(r.stats[5]>1)details.push(['party',r.stats[5]]);
  const best=bestResult(rows,r);
  if(best)details.push(['best',best.score.toLocaleString()]);
  for(const [key,value] of details)list.append(el('dt',t('hotel.result.'+key)),el('dd',String(value)));
  body.append(list);
  // Saving is silent on success. Only an actionable exception is shown.
  if(!saved)body.append(el('p',t('hotel.result.unsaved'),'night-hotel-result-note'));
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
  if(actions){
    const controls=el('div',undefined,'night-hotel-result-actions');
    if(actions.retry){const b=el('button',t('hotel.result.retryFrom')+' '+doorNumber(actions.checkpoint),'btn night-hotel-result-primary');b.type='button';b.addEventListener('click',actions.retry);controls.append(b);}
    else if(failed)controls.append(el('p',t('hotel.result.hostRetry'),'night-hotel-result-note'));
    const leave=el('button',t('hotel.result.lobby'),'btn');leave.type='button';leave.addEventListener('click',actions.leave);controls.append(leave);
    body.append(controls);
  }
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
