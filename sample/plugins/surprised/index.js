// Prefer animated mouth morphs so surprise keeps a natural breathing rhythm; use the native preset when unavailable.
import { reducedMotion } from 'metaroom/reduced-motion.js';
import {
  adjustableExpressions, availableExpressions, CUSTOM_EXPRESSION,
  getActiveExpression, getCustomExpression, setCustomExpression, setExpression
} from '@metaroom/avatar/avatar-expression-state.js';
import { scaredMouth } from 'metaroom/avatar/scared-mouth.js';
import { scaredBrows } from 'metaroom/avatar/scared-brows.js';

export function surpriseWeights(parts, time=0, reduced=false) {
  const weights={};
  if(parts.has('eyeWide'))weights.eyeWide=1;
  Object.assign(weights,scaredBrows({lift:1,has:id=>parts.has(id)}));
  Object.assign(weights,scaredMouth({open:.72,time,tremble:reduced?.3:1,has:id=>parts.has(id)}));
  return weights;
}
export function surpriseMode(parts, native) {
  const eyes=parts.has('eyeWide'), mouth=parts.has('mouthO')||parts.has('mouthOpen');
  return mouth?'custom':native?'native':eyes||parts.has('browUp')||parts.has('browSad')?'custom':null;
}

export default function surprised({ player }) {
  return {
    id:'surprised',
    setup(context) {
      
      let previous=null,current={},time=0;
      const parts=()=>new Set(adjustableExpressions().map(({id})=>id));
      const native=()=>availableExpressions().some(({id})=>id==='surprised');
      const mode=()=>surpriseMode(parts(),native());
      const ownsCustom=()=>previous!==null&&Object.entries(current).every(([id,w])=>getCustomExpression()[id]===w);
      const isActive=()=>getActiveExpression()==='surprised'||getActiveExpression()===CUSTOM_EXPRESSION&&ownsCustom();
      function apply(){
        setCustomExpression(surpriseWeights(parts(),time,reducedMotion.matches));
        current=getCustomExpression();
      }
      function toggle(){
        if(isActive()){
          const active=getActiveExpression();setExpression(active);
          if(ownsCustom())setCustomExpression(previous);
          previous=null;return;
        }
        if(mode()==='native'){setExpression('surprised');return;}
        if(mode()!=='custom')return;
        previous=getCustomExpression();time=0;apply();
        if(getActiveExpression()!==CUSTOM_EXPRESSION)setExpression(CUSTOM_EXPRESSION);
      }
      const breath = () => context.input.controls.run('surpriseBreath');
      const gaze=()=>isActive()?.8:0;
      context.hooks.on('player:update',dt=>{
        if(previous!==null&&!isActive()){
          if(ownsCustom())setCustomExpression(previous);
          previous=null;
        }
        if(getActiveExpression()!==CUSTOM_EXPRESSION||!ownsCustom())return;
        time+=Math.max(0,Number.isFinite(dt)?dt:0);apply();
      }, { active: () => previous !== null });
      context.hooks.filter('render:rate',rate=>isActive()?Math.max(rate,30):rate);
      context.hooks.filter('player:pose-context',pose=>({...pose,anxiousGaze:Math.max(pose.anxiousGaze??0,gaze()*(reducedMotion.matches?.35:1))}));
      context.hooks.filter('multiplayer:action',action=>gaze()>(action.hotelGaze??0)
        ? {...action,hotelGaze:gaze(),hotelGazeTime:Math.round(player.controller.eyes.time*1000)/1000}:action);
      // Keep the native expression when the model provides one.
      context.hooks.filter('player:expression-items',items=>mode()&&native()
        ? items.map(item=>item.id==='surprised'?{...item,active:isActive(),run:toggle,hold:breath}:item):items);
      context.menu.add('expression',()=>!native()&&mode()?[{
        label:context.t('sample.expression.surprised'),icon:'face-surprise',order:50,active:isActive(),run:toggle,hold:breath
      }]:[]);
    }
  };
}
