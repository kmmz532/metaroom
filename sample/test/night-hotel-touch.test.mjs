import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHotelTouchUi} from '../plugins/night-hotel/api/touch-ui.js';
test('hotel touch controls reuse guarded commands and restore lobby class',()=>{
 const old=globalThis.document,classes=new Set(),calls=[];
 const node=()=>({children:[],listeners:{},attributes:{},dataset:{},append(...nodes){this.children.push(...nodes);},setAttribute(k,v){this.attributes[k]=v;},getAttribute(k){return this.attributes[k];},hasAttribute(k){return Object.hasOwn(this.attributes,k);},toggleAttribute(k,force){const on=force??!this.hasAttribute(k);if(on)this.attributes[k]='';else delete this.attributes[k];return on;},addEventListener(k,v){this.listeners[k]=v;}});
 globalThis.document={createElement:node,body:{classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)}}};
 try{
  let blocked=false,modal=false,prone=false;
  const hud=node(),player={view:{state:{mode:'firstPerson'}},movement:{isProne:()=>prone,state:{deepCrouchBlend:0}}};
  const ui=createHotelTouchUi({hud,player,t:(k,params)=>params?.mode??k,app:{ui:{modal:{isOpen:()=>modal}},input:{controls:{run:id=>calls.push(id)}}},hooks:{applyFilters:()=>!blocked}});
  ui.enter();assert.ok(classes.has('night-hotel-active'));
  const controls=hud.children[0].children;
  const menu=controls.find(n=>n.className==='night-hotel-touch-menu'),view=controls.find(n=>n.className==='night-hotel-touch-view'),actions=controls.find(n=>n.className==='night-hotel-touch-actions');
  assert.ok(menu&&view&&actions);
  const [crawl,crouch,jump]=actions.children;
  jump.listeners.click();menu.listeners.click();view.listeners.click();assert.deepEqual(calls,['jump','menu','cycleView']);
  blocked=true;crouch.listeners.click();view.listeners.click();assert.equal(calls.length,3);
  blocked=false;modal=true;jump.listeners.click();view.listeners.click();assert.equal(calls.length,3);
  modal=false;
  prone=true;ui.update(true);assert.equal(crawl.getAttribute('aria-pressed'),'true');assert.equal(jump.disabled,true);
  assert.equal(view.disabled,false);assert.equal(view.textContent,'metaroom.player.view.firstPerson');
  player.view.state.mode='thirdPerson';ui.update(false,true);
  assert.equal(view.textContent,'metaroom.player.view.thirdPerson');assert.equal(view.disabled,true);
  ui.update(false,false);assert.equal(view.disabled,false);assert.equal(jump.disabled,false);
  ui.guide('crouch');assert.ok(crouch.hasAttribute('data-guide'));assert.ok(!crawl.hasAttribute('data-guide'));
  ui.guide('jump');assert.ok(!crouch.hasAttribute('data-guide'));assert.ok(jump.hasAttribute('data-guide'));
  ui.leave();assert.equal(classes.size,0);assert.ok(!jump.hasAttribute('data-guide'));
 }finally{if(old===undefined)delete globalThis.document;else globalThis.document=old;}
});
