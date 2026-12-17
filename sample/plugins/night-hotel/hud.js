import { formatDuration } from './results.js';
import { lockpickCount, sideKeyTaken, sideUnlocked } from './game.js';
const slots=[['flashlight','flashlight','F'],['key','key',''],['sideKey','key',''],['lockpick','screwdriver',''],['glowstick','lightbulb','']];
function setText(el,text){if(el.textContent!==text)el.textContent=text;}
export function createHotelHud(t){
  const hud=document.createElement('section');
  hud.className='night-hotel-hud';hud.hidden=true;
  hud.innerHTML='<div class="night-hotel-vignette"></div><div class="night-hotel-panel"><strong></strong><div class="night-hotel-meta"></div><div class="night-hotel-progress"><i></i></div></div><div class="night-hotel-objective"><p aria-live="polite"></p></div><div class="night-hotel-inventory"></div><div class="night-hotel-status"><div data-party></div><div data-time></div><div class="night-hotel-controls"><button type="button" data-retry hidden></button><button type="button" data-result hidden></button></div></div>';
  const inventory=hud.querySelector('.night-hotel-inventory');
  inventory.setAttribute('aria-label',t('hotel.inventory'));
  const items=slots.map(([name,icon,key],index)=>{
    const node=document.createElement(index===0?'button':'div');
    if(index===0)node.type='button';
    node.className='night-hotel-slot';
    node.innerHTML='<small></small><i class="fa-solid fa-'+icon+'" aria-hidden="true"></i><span></span><b></b>';
    node.querySelector('small').textContent=key;
    node.querySelector('span').textContent=t('hotel.'+name);
    node.title=t('hotel.'+name);
    inventory.append(node);return node;
  });
  const light=items[0], retry=hud.querySelector('[data-retry]'),result=hud.querySelector('[data-result]');
  retry.textContent=t('hotel.retry');result.textContent=t('hotel.result.title');
  for(const b of [light,retry,result])b.addEventListener('pointerdown',e=>e.stopPropagation());
  function update(s,room,battery,flashlightOn,glowTime){
    const n=room.number;
    const values=[Math.ceil(battery)+'%',s.key?'1':'',sideKeyTaken(s,s.room)&&!sideUnlocked(s,s.room)?'1':'',lockpickCount(s)?String(lockpickCount(s)):'',glowTime>0?Math.ceil(glowTime)+'s':''];
    items.forEach((node,i)=>{
      setText(node.querySelector('b'),values[i]||'—');
      node.dataset.empty=String(i===0?battery<=0:!values[i]);
    });
    light.dataset.active=String(flashlightOn);
    light.setAttribute('aria-pressed',String(flashlightOn));
    light.title=t(flashlightOn?'hotel.lightOff':'hotel.lightOn');
    setText(hud.querySelector('[data-party]'),t('hotel.team')+' '+s.party.length);
    setText(hud.querySelector('[data-time]'),formatDuration(s.stats[0]));
    setText(hud.querySelector('.night-hotel-meta'),t('hotel.layout.'+room.plan.layout));
  }
  return {hud,title:hud.querySelector('strong'),progress:hud.querySelector('.night-hotel-progress i'),hint:hud.querySelector('p'),light,retry,result,update};
}
