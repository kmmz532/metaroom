// Hotel-only presentation of existing metaroom commands. No duplicate input state.
export function createHotelTouchUi({hud,app,hooks,player,t}){
 const panel=document.createElement('div');panel.className='night-hotel-touch';
 const menu=document.createElement('button');menu.type='button';menu.className='night-hotel-touch-menu';menu.setAttribute('aria-label',t('hotel.touch.menu'));menu.innerHTML='<i class="night-hotel-icon icon-menu" aria-hidden="true"></i>';
 const view=document.createElement('button');view.type='button';view.className='night-hotel-touch-view';
 const actions=document.createElement('div');actions.className='night-hotel-touch-actions';
 const buttons=new Map();
 function run(id){
  if(app.ui.modal.isOpen()||!hooks.applyFilters('input:command',true,id))return;
  app.input.controls.run(id);
 }
 for(const [id,icon] of [['prone','crawl'],['crouch','crouch'],['jump','jump']]){
  const button=document.createElement('button');button.type='button';button.className='night-hotel-touch-button';
  button.dataset.command=id;
  const glyph=document.createElement('i');glyph.className='night-hotel-icon icon-'+icon;glyph.setAttribute('aria-hidden','true');
  const label=document.createElement('span');label.textContent=t('hotel.touch.'+id);button.append(glyph,label);
  button.setAttribute('aria-label',label.textContent);button.addEventListener('click',()=>run(id));actions.append(button);buttons.set(id,button);
 }
 menu.addEventListener('click',()=>run('menu'));
 view.addEventListener('click',()=>run('cycleView'));
 panel.append(menu,view,actions);hud.append(panel);
 for(const name of ['pointerdown','pointerup','pointercancel','contextmenu'])panel.addEventListener(name,e=>e.stopPropagation());
 let mode=null;
 function update(blocked=false,ended=false){
  view.disabled=ended;
  if(mode!==player.view.state.mode){mode=player.view.state.mode;view.textContent=t('metaroom.player.viewButton',{mode:t('metaroom.player.view.'+mode)});}
  for(const [id,button] of buttons){
   button.disabled=blocked;
   if(id!=='jump'){
    const pressed=id==='prone'?player.movement.isProne():player.movement.state.deepCrouchBlend>.5;
    if(button.getAttribute('aria-pressed')!==String(pressed))button.setAttribute('aria-pressed',String(pressed));
   }
  }
 }
 function guide(id){for(const [name,button] of buttons){const on=name===id;if(button.hasAttribute('data-guide')!==on)button.toggleAttribute('data-guide',on);}}
 return {enter(){document.body.classList.add('night-hotel-active');},leave(){guide(null);document.body.classList.remove('night-hotel-active');},update,guide};
}
