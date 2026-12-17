import * as THREE from 'three';

// Like clubroom's monitor, the interactive HTML surface is projected onto
// the real monitor. There is no independent modal-shaped screen or backdrop.
export function createTerminalView({camera,modal,hooks,t}){
 const frame=document.createElement('div');frame.className='hotel-monitor-frame';frame.hidden=true;
 frame.setAttribute('role','dialog');frame.setAttribute('aria-modal','true');frame.setAttribute('aria-label',t('hotel.terminal'));frame.tabIndex=-1;
 const bar=document.createElement('div');bar.className='hotel-monitor-bar';bar.hidden=true;
 const closeButton=document.createElement('button');closeButton.type='button';closeButton.className='btn';closeButton.textContent=t('metaroom.dialog.close');
 bar.append(closeButton);document.body.append(frame,bar);
 let room=null;
 const target=new THREE.Vector3(),normal=new THREE.Vector3(),corner=new THREE.Vector3(),position=new THREE.Vector3();
 const id='hotel-monitor',width=.56,height=.35;
 const active=()=>room!==null;
 function close(){
  if(!room)return;
  room=null;frame.hidden=bar.hidden=true;frame.replaceChildren();
  document.body.classList.remove('hotel-monitor-open');modal.close(id);
 }
 function open(next,body){
  if(!next||(!active()&&modal.isOpen()))return false;
  room=next;frame.replaceChildren(body);frame.hidden=bar.hidden=false;
  if(document.pointerLockElement)document.exitPointerLock();
  modal.open(id);document.body.classList.add('hotel-monitor-open');
  frame.focus({preventScroll:true});return true;
 }
 function cameraPose(){
  if(!room)return;
  room.group.updateWorldMatrix(true,false);
  target.set(-2.15,1.54,-2.027);room.group.localToWorld(target);
  normal.set(0,0,1).transformDirection(room.group.matrixWorld);
  const tan=Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()/2));
  const distance=Math.max(height/(2*tan*.60),width/(2*tan*camera.aspect*.91));
  position.copy(target).addScaledVector(normal,distance);
  camera.position.copy(position);camera.lookAt(target);camera.updateMatrixWorld(true);
 }
 function project(){
  if(!room)return;
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const x of [-1,1])for(const y of [-1,1]){
   corner.set(-2.15+x*width/2,1.54+y*height/2,-2.027);
   room.group.localToWorld(corner);corner.project(camera);
   const px=(corner.x+1)*innerWidth/2,py=(1-corner.y)*innerHeight/2;
   left=Math.min(left,px);right=Math.max(right,px);top=Math.min(top,py);bottom=Math.max(bottom,py);
  }
  frame.style.left=left+'px';frame.style.top=top+'px';frame.style.width=(right-left)+'px';frame.style.height=(bottom-top)+'px';
 }
 closeButton.addEventListener('click',close);
 for(const el of [frame,bar])for(const event of ['pointerdown','pointerup','touchstart','wheel','contextmenu'])el.addEventListener(event,e=>e.stopPropagation());
 hooks.filter('view:override',done=>{if(!active())return done;cameraPose();return true;});
 hooks.guard('view:avatar',()=>!active());hooks.guard('view:arms',()=>!active());
 hooks.guard('look:enabled',()=>!active());hooks.guard('input:interact-click',()=>!active());
 hooks.guard('dialog:open',()=>!active());
 hooks.guard('input:keydown',e=>{if(!active())return true;if(e.key==='Escape'){e.preventDefault();close();return false;}return true;});
 hooks.on('player:render',()=>{if(active()){cameraPose();project();}});
 frame.addEventListener('keydown',e=>{
  if(e.key!=='Tab')return;
  const buttons=[...frame.querySelectorAll('button:not(:disabled):not([tabindex="-1"]),[role="tabpanel"][tabindex="0"]'),closeButton];
  if(!buttons.length)return;
  const i=buttons.indexOf(document.activeElement);
  if(i<0||(!e.shiftKey&&i===buttons.length-1)||(e.shiftKey&&i===0)){e.preventDefault();buttons[e.shiftKey?buttons.length-1:0].focus();}
 });
 closeButton.addEventListener('keydown',e=>{if(e.key==='Tab'&&!e.shiftKey){e.preventDefault();frame.querySelector('button:not(:disabled):not([tabindex="-1"])')?.focus();}});
 return {active,open,close,dispose(){close();frame.remove();bar.remove();}};
}
