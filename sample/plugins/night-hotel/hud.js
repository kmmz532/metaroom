import { createHorrorInstruction } from './api/hud.js';
import { createInventorySlots } from './api/inventory-slots.js';
import { renderFailureFrame } from './api/failure-sequence.js';
import { difficultyOf, heartsOf, inventoryOf, rulesFor, sideKeyTaken, sideUnlocked } from './game.js';
import { ROOM_COUNT, doorNumber } from '../../rooms/night-hotel/room-plan.js';
import { createItemThumbnails } from '../../rooms/night-hotel/items.js';
const labels={F:'flashlight',P:'lockpick',L:'lighter',W:'watch',S:'salt'};
const setText=(el,text)=>{if(el.textContent!==text)el.textContent=text;};
export function createHotelHud(t,renderer,{press=()=>{}}={}){
 const hud=document.createElement('section');hud.className='night-hotel-hud';hud.hidden=true;
 hud.innerHTML='<div class="night-hotel-vignette"></div><div class="night-hotel-failure" hidden aria-hidden="true"><span></span></div><div class="night-hotel-panel"><strong><span data-room></span><small>/ '+doorNumber(ROOM_COUNT)+'</small></strong></div><div class="night-hotel-objective"><p aria-live="polite"></p></div><div class="night-hotel-guide" hidden><p aria-live="polite" aria-atomic="true"></p></div><div class="night-hotel-inventory"></div><div class="night-hotel-status"><div data-shared><i class="night-hotel-icon icon-key" aria-hidden="true"></i><span></span></div><div data-coins><i class="night-hotel-icon icon-coins" aria-hidden="true"></i><span></span></div><div data-effect><i class="night-hotel-icon icon-hourglass" aria-hidden="true"></i><span></span></div><div data-party></div><div class="night-hotel-controls"><button type="button" data-retry hidden></button><button type="button" data-result hidden></button></div></div>';
 const inventory=hud.querySelector('.night-hotel-inventory');inventory.setAttribute('aria-label',t('hotel.inventory'));
 // Made while the hotel is being prepared, or on the first update if the player is already there.
 let images={},drawn=null;
 const drawItems=()=>drawn??=createItemThumbnails(renderer).then(urls=>{images=urls;});
 const slots=createInventorySlots({container:inventory,emptyLabel:t('hotel.emptySlot'),onUse:press});
 const retry=hud.querySelector('[data-retry]'),result=hud.querySelector('[data-result]');
 retry.textContent=t('hotel.retry');result.textContent=t('hotel.result.title');
 for(const b of [retry,result])b.addEventListener('pointerdown',e=>e.stopPropagation());
 const hearts=document.createElement('div');hearts.className='night-hotel-hearts';hearts.hidden=true;hearts.setAttribute('role','img');inventory.append(hearts);
 const shared=hud.querySelector('[data-shared]'),effect=hud.querySelector('[data-effect]'),coins=hud.querySelector('[data-coins]'),party=hud.querySelector('[data-party]');
 function update(s,room,battery,selected,glowTime,id,fuel,blocked,watch=''){
  drawItems();
  const bag=inventoryOf(s,id);
  slots.nodes.forEach((_,i)=>{
   const code=bag[i];
   slots.set(i,code?{id:code,label:t('hotel.'+labels[code]),image:images[code],charge:code==='F'?battery:code==='L'?fuel:null}:null,
    {active:i===selected,disabled:blocked});
  });
  const keys=[];if(s.key)keys.push(t('hotel.key'));
  if(sideKeyTaken(s,room.number)&&!sideUnlocked(s,room.number))keys.push(t('hotel.sideKey'));
  shared.hidden=!keys.length;setText(shared.querySelector('span'),keys.join(' / '));
  const effects=[watch,glowTime>0?t('hotel.glowstick')+' · '+Math.ceil(glowTime)+'s':''].filter(Boolean);
  effect.hidden=!effects.length;setText(effect.querySelector('span'),effects.join(' / '));
  coins.hidden=!s.coins;setText(coins.querySelector('span'),String(s.coins));
  coins.setAttribute('aria-label',t('hotel.shop.purse',{count:s.coins}));
  const total=rulesFor(difficultyOf(s)).hearts,left=heartsOf(s,id);
  hearts.hidden=!total;
  if(hearts.dataset.left!==String(left)||hearts.childElementCount!==total){
   // The class restarts its animation only when a heart was lost.
   hearts.classList.toggle('lost',Number(hearts.dataset.left)>left);
   hearts.dataset.left=String(left);
   hearts.setAttribute('aria-label',t('hotel.hearts',{count:left,total}));
   hearts.replaceChildren(...Array.from({length:total},(_,i)=>{const heart=document.createElement('i');heart.className='night-hotel-icon icon-heart';heart.dataset.full=String(i<left);return heart;}));
  }
  party.hidden=s.party.length<=1;setText(party,t('hotel.team')+' '+s.party.length);
 }
 const hint=hud.querySelector('.night-hotel-objective p'),guide=hud.querySelector('.night-hotel-guide');
 const instruction = createHorrorInstruction(hint, guide);
 const curtain=hud.querySelector('.night-hotel-failure');
 setText(curtain.querySelector('span'),t('hotel.result.failed'));
 function failure(frame){ renderFailureFrame(hud, curtain, frame); }
 return {hud,title:hud.querySelector('[data-room]'),items:slots.nodes,drawItems,retry,result,update,instruction,failure};
}
