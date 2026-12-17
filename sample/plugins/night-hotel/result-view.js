import { bestResult, formatDuration, resultMode } from './results.js';
import { doorNumber, ROOM_COUNT } from './game.js';
function el(tag,text,className){
  const n=document.createElement(tag);
  if(text!==undefined)n.textContent=text;
  if(className)n.className=className;
  return n;
}
export function resultView(r,rows,t,saved){
  const body=el('div',undefined,'night-hotel-result');
  body.append(el('div',t('hotel.result.clear'),'night-hotel-result-heading'));
  const metrics=el('div',undefined,'night-hotel-result-metrics');
  for(const [key,value] of [['time',formatDuration(r.stats[0])],['score',r.score.toLocaleString()]]){
    const cell=el('div');cell.append(el('small',t('hotel.result.'+key)),el('strong',value));metrics.append(cell);
  }
  body.append(metrics);
  const list=el('dl',undefined,'night-hotel-result-details');
  for(const [key,value] of [['start',doorNumber(r.start)],['rooms',(r.end??30)-r.start+1],['keys',r.stats[1]],['sideKeys',r.stats[2]],['encounters',r.stats[3]],['picks',r.stats[4]],['party',r.stats[5]],['mode',t('hotel.result.'+resultMode(r))]])
    list.append(el('dt',t('hotel.result.'+key)),el('dd',String(value)));
  body.append(list);
  const best=bestResult(rows,r);
  if(best)body.append(el('p',t('hotel.result.best')+': '+best.score.toLocaleString()+' / '+formatDuration(best.stats[0]),'night-hotel-result-note'));
  body.append(el('p',t('hotel.result.scoring'),'night-hotel-result-note'),el('p',t(saved?'hotel.result.saved':'hotel.result.unsaved'),'night-hotel-result-note'));
  return body;
}
export function historyView(rows,t,onSelect){
  const body=el('div',undefined,'night-hotel-history');
  body.append(el('p',t('hotel.result.historyHelp')));
  if(!rows.length)body.append(el('p',t('hotel.result.empty')));
  for(const r of rows){
    const b=el('button',undefined,'btn night-hotel-history-row');b.type='button';
    const label=el('span',doorNumber(r.start)+' → '+doorNumber(r.end??30)+' · '+t('hotel.result.'+resultMode(r)));
    label.append(el('small',new Date(r.date).toLocaleString()));
    const value=el('span',r.score.toLocaleString());value.append(el('small',formatDuration(r.stats[0])));
    b.append(label,value);b.addEventListener('click',()=>onSelect(r));body.append(b);
  }
  return body;
}
