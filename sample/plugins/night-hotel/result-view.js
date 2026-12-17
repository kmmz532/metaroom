import { bestResult, formatDuration, resultMode, resultOutcome, clearedRooms } from './results.js';
import { doorNumber } from './game.js';
function el(tag,text,className){
  const n=document.createElement(tag);
  if(text!==undefined)n.textContent=text;
  if(className)n.className=className;
  return n;
}
export function resultView(r,rows,t,saved,actions=null){
  const failed=resultOutcome(r)==='failed';
  const body=el('div',undefined,'night-hotel-result');
  const heading=el('div',undefined,'night-hotel-result-heading');
  heading.dataset.outcome=resultOutcome(r);
  const medal=el('i',undefined,'night-hotel-icon '+(failed?'icon-hourglass':'icon-trophy'));medal.setAttribute('aria-hidden','true');
  heading.append(medal,el('span',t(failed?'hotel.result.failed':'hotel.result.clear')));body.append(heading);
  if(failed)body.append(el('p',t('hotel.result.reached')+': '+doorNumber(r.end),'night-hotel-result-reached'));
  if(failed&&r.failure){
    const [room,cause]=r.failure;
    body.append(el('p',t('hotel.result.failureRoom')+': '+doorNumber(room)+' · '+t('hotel.result.cause.'+cause),'night-hotel-result-reached'));
  }
  const metrics=el('div',undefined,'night-hotel-result-metrics');
  for(const [key,value] of [['time',formatDuration(r.stats[0])],['score',r.score.toLocaleString()]]){
    const cell=el('div');const icon=el('i',undefined,'night-hotel-icon '+(key==='time'?'icon-hourglass':'icon-trophy'));icon.setAttribute('aria-hidden','true');cell.append(icon,el('small',t('hotel.result.'+key)),el('strong',value));metrics.append(cell);
  }
  body.append(metrics);
  const list=el('dl',undefined,'night-hotel-result-details');
  for(const [key,value] of [['start',doorNumber(r.start)],['rooms',clearedRooms(r)],['keys',r.stats[1]],['sideKeys',r.stats[2]],['encounters',r.stats[3]],['picks',r.stats[4]],['party',r.stats[5]],['mode',t('hotel.result.'+resultMode(r))]])
    list.append(el('dt',t('hotel.result.'+key)),el('dd',String(value)));
  body.append(list);
  const best=bestResult(rows,r);
  if(best)body.append(el('p',t('hotel.result.best')+': '+best.score.toLocaleString()+' / '+formatDuration(best.stats[0]),'night-hotel-result-note'));
  body.append(el('p',t('hotel.result.scoring'),'night-hotel-result-note'),el('p',t(saved?'hotel.result.saved':'hotel.result.unsaved'),'night-hotel-result-note'));
  if(actions){
    const controls=el('div',undefined,'night-hotel-result-actions');
    if(actions.retry){const b=el('button',t('hotel.result.retryFrom')+' '+doorNumber(actions.checkpoint),'btn');b.type='button';b.addEventListener('click',actions.retry);controls.append(b);}
    else if(failed)controls.append(el('p',t('hotel.result.hostRetry'),'night-hotel-result-note'));
    const leave=el('button',t('hotel.result.lobby'),'btn');leave.type='button';leave.addEventListener('click',actions.leave);controls.append(leave);
    body.append(controls);
  }
  return body;
}
export function historyView(rows,t,onSelect){
  const body=el('div',undefined,'night-hotel-history');
  body.append(el('p',t('hotel.result.historyHelp')));
  if(!rows.length)body.append(el('p',t('hotel.result.empty')));
  for(const r of rows){
    const b=el('button',undefined,'btn night-hotel-history-row');b.type='button';
    const label=el('span',doorNumber(r.start)+' → '+doorNumber(r.end??30)+' · '+t('hotel.result.'+resultMode(r)));
    label.append(el('small',t(resultOutcome(r)==='failed'?'hotel.result.failed':'hotel.result.clear')+' · '+new Date(r.date).toLocaleString()));
    const value=el('span',r.score.toLocaleString());value.append(el('small',formatDuration(r.stats[0])));
    b.append(label,value);b.addEventListener('click',()=>onSelect(r));body.append(b);
  }
  return body;
}
