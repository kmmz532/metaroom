import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHotelTouchUi} from '../sample/plugins/night-hotel/touch-ui.js';
test('hotel touch controls reuse guarded commands and restore lobby class',()=>{
 const old=globalThis.document,classes=new Set(),calls=[];
 const node=()=>({children:[],listeners:{},attributes:{},dataset:{},append(...nodes){this.children.push(...nodes);},setAttribute(k,v){this.attributes[k]=v;},getAttribute(k){return this.attributes[k];},hasAttribute(k){return Object.hasOwn(this.attributes,k);},toggleAttribute(k,force){const on=force??!this.hasAttribute(k);if(on)this.attributes[k]='';else delete this.attributes[k];return on;},addEventListener(k,v){this.listeners[k]=v;}});
 globalThis.document={createElement:node,body:{classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)}}};
 try{
  let blocked=false,modal=false,prone=false;
  const hud=node(),player={movement:{isProne:()=>prone,state:{deepCrouchBlend:0}}};
  const ui=createHotelTouchUi({hud,player,t:k=>k,app:{modal:{isOpen:()=>modal},controls:{run:id=>calls.push(id)}},hooks:{applyFilters:()=>!blocked}});
  ui.enter();assert.ok(classes.has('night-hotel-active'));
  const [menu,actions]=hud.children[0].children;
  const [crawl,crouch,jump]=actions.children;
  jump.listeners.click();menu.listeners.click();assert.deepEqual(calls,['jump','menu']);
  blocked=true;crouch.listeners.click();assert.equal(calls.length,2);
  blocked=false;modal=true;jump.listeners.click();assert.equal(calls.length,2);
  prone=true;ui.update(true);assert.equal(crawl.getAttribute('aria-pressed'),'true');assert.equal(jump.disabled,true);
  ui.guide('crouch');assert.ok(crouch.hasAttribute('data-guide'));assert.ok(!crawl.hasAttribute('data-guide'));
  ui.guide('jump');assert.ok(!crouch.hasAttribute('data-guide'));assert.ok(jump.hasAttribute('data-guide'));
  ui.leave();assert.equal(classes.size,0);assert.ok(!jump.hasAttribute('data-guide'));
 }finally{if(old===undefined)delete globalThis.document;else globalThis.document=old;}
});
