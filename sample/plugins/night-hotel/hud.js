import { inventoryOf, sideKeyTaken, sideUnlocked } from './game.js';
import { ROOM_COUNT, doorNumber } from '../../rooms/night-hotel/room-plan.js';
import { createItemThumbnails } from '../../rooms/night-hotel/items.js';
const labels={F:'flashlight',P:'lockpick',L:'lighter'};
const setText=(el,text)=>{if(el.textContent!==text)el.textContent=text;};
export function createHotelHud(t,renderer){
 const hud=document.createElement('section');hud.className='night-hotel-hud';hud.hidden=true;
 hud.innerHTML='<div class="night-hotel-vignette"></div><div class="night-hotel-failure" hidden aria-hidden="true"><span></span></div><div class="night-hotel-panel"><strong><span data-room></span><small>/ '+doorNumber(ROOM_COUNT)+'</small></strong></div><div class="night-hotel-objective"><p aria-live="polite"></p></div><div class="night-hotel-guide" hidden><p aria-live="polite" aria-atomic="true"></p></div><div class="night-hotel-inventory"></div><div class="night-hotel-status"><div data-shared><i class="night-hotel-icon icon-key" aria-hidden="true"></i><span></span></div><div data-effect><i class="night-hotel-icon icon-hourglass" aria-hidden="true"></i><span></span></div><div data-party></div><div class="night-hotel-controls"><button type="button" data-retry hidden></button><button type="button" data-result hidden></button></div></div>';
 const inventory=hud.querySelector('.night-hotel-inventory');inventory.setAttribute('aria-label',t('hotel.inventory'));
 // Made while the hotel is being prepared, or on the first update if the player is already there.
 let images={},drawn=null;
 const drawItems=()=>drawn??=createItemThumbnails(renderer).then(urls=>{images=urls;for(const node of items)delete node.dataset.item;});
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
  drawItems();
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
   const charge=code==='F'?battery:code==='L'?fuel:null;
   setText(node.querySelector('b'),charge===null?'':Math.ceil(charge)+'%');
   node.dataset.meter=String(charge!==null);node.dataset.low=String(charge!==null&&charge<20);
   if(charge!==null)node.style.setProperty('--charge',Math.max(0,Math.min(100,charge))+'%');
   // Fall back to the item label if WebGL thumbnails could not be generated.
   if(charge!==null&&!images[code])node.dataset.meter='false';
   node.dataset.empty=String(!code);node.dataset.active=String(Boolean(code)&&i===selected);
   node.setAttribute('aria-pressed',String(Boolean(code)&&i===selected));node.disabled=!code||blocked;
  });
  const keys=[];if(s.key)keys.push(t('hotel.key'));
  if(sideKeyTaken(s,room.number)&&!sideUnlocked(s,room.number))keys.push(t('hotel.sideKey'));
  shared.hidden=!keys.length;setText(shared.querySelector('span'),keys.join(' / '));
  effect.hidden=glowTime<=0;setText(effect.querySelector('span'),glowTime>0?t('hotel.glowstick')+' · '+Math.ceil(glowTime)+'s':'');
  party.hidden=s.party.length<=1;setText(party,t('hotel.team')+' '+s.party.length);
 }
 const hint=hud.querySelector('.night-hotel-objective p'),guide=hud.querySelector('.night-hotel-guide');
 function instruction(text,urgent=false,danger=false){
  setText(hint,urgent?'':text);setText(guide.querySelector('p'),urgent?text:'');
  guide.hidden=!urgent||!text;
  guide.dataset.danger=String(danger);hint.parentElement.dataset.danger=String(danger);
 }
 const curtain=hud.querySelector('.night-hotel-failure');
 setText(curtain.querySelector('span'),t('hotel.result.failed'));
 function failure(frame){
  if(!frame){curtain.hidden=true;delete hud.dataset.ending;return;}
  curtain.hidden=false;
  if(hud.dataset.ending!==frame.stage)hud.dataset.ending=frame.stage;
  curtain.style.setProperty('--darkness',String(frame.darkness));
  curtain.style.setProperty('--ending-title',String(frame.title));
 }
 return {hud,title:hud.querySelector('[data-room]'),items,drawItems,retry,result,update,instruction,failure};
}
