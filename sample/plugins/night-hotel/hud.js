import { inventoryOf, sideKeyTaken, sideUnlocked } from './game.js';
import { createItemThumbnails } from './items.js';
const labels={F:'flashlight',P:'lockpick',L:'lighter'};
const setText=(el,text)=>{if(el.textContent!==text)el.textContent=text;};
export function createHotelHud(t){
 const hud=document.createElement('section');hud.className='night-hotel-hud';hud.hidden=true;
 hud.innerHTML='<div class="night-hotel-vignette"></div><div class="night-hotel-panel"><strong></strong></div><div class="night-hotel-objective"><p aria-live="polite"></p></div><div class="night-hotel-inventory"></div><div class="night-hotel-status"><div data-shared></div><div data-effect></div><div data-party></div><div class="night-hotel-controls"><button type="button" data-retry hidden></button><button type="button" data-result hidden></button></div></div>';
 const inventory=hud.querySelector('.night-hotel-inventory');inventory.setAttribute('aria-label',t('hotel.inventory'));
 const images=createItemThumbnails();
 const items=Array.from({length:5},(_,index)=>{
  const node=document.createElement('button');node.type='button';node.className='night-hotel-slot';
  node.innerHTML='<small></small><img alt="" hidden><span></span><b></b>';
  node.querySelector('small').textContent=String(index+1);
  inventory.append(node);return node;
 });
 const retry=hud.querySelector('[data-retry]'),result=hud.querySelector('[data-result]');
 retry.textContent=t('hotel.retry');result.textContent=t('hotel.result.title');
 for(const b of [...items,retry,result])b.addEventListener('pointerdown',e=>e.stopPropagation());
 const shared=hud.querySelector('[data-shared]'),effect=hud.querySelector('[data-effect]'),party=hud.querySelector('[data-party]');
 function update(s,room,battery,selected,glowTime,id,fuel,blocked){
  const bag=inventoryOf(s,id);
  items.forEach((node,i)=>{
   const code=bag[i],name=code?t('hotel.'+labels[code]):'';
   if(node.dataset.item!==(code||'')){
    node.dataset.item=code||'';
    const image=node.querySelector('img');
    image.hidden=!images[code];if(images[code])image.src=images[code];else image.removeAttribute('src');
    setText(node.querySelector('span'),name);node.title=name;
    node.setAttribute('aria-label',name||t('hotel.emptySlot'));
   }
   setText(node.querySelector('b'),code==='F'?Math.ceil(battery)+'%':code==='L'?Math.ceil(fuel)+'%':'');
   node.dataset.empty=String(!code);node.dataset.active=String(Boolean(code)&&i===selected);
   node.setAttribute('aria-pressed',String(Boolean(code)&&i===selected));node.disabled=!code||blocked;
  });
  const keys=[];if(s.key)keys.push(t('hotel.key')+' × 1');
  if(sideKeyTaken(s,room.number)&&!sideUnlocked(s,room.number))keys.push(t('hotel.sideKey')+' × 1');
  shared.hidden=!keys.length;setText(shared,keys.length?t('hotel.shared')+' · '+keys.join(' / '):'');
  effect.hidden=glowTime<=0;setText(effect,glowTime>0?t('hotel.glowstick')+' · '+Math.ceil(glowTime)+'s':'');
  party.hidden=s.party.length<=1;setText(party,t('hotel.team')+' '+s.party.length);
 }
 return {hud,title:hud.querySelector('strong'),hint:hud.querySelector('p'),items,retry,result,update};
}
