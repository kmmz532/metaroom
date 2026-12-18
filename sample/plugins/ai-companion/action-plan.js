import { validateToolArgs, executeTool } from './agent-tools.js';

// execute() returns true for immediate completion, or a handle with
// poll(dt): 'running' | 'done' | 'failed' and optional cancel(). No promises
// or model calls in the frame loop.
export function createActionPlan({registry,onFailure=()=>{},onComplete=()=>{}}){
 let steps=[],current=null,context=null,offered=[],elapsed=0;
 function cancel(){
  current?.cancel?.();current=null;steps=[];context=null;elapsed=0;
 }
 function fail(){const ended=context;cancel();onFailure(ended);}
 function start(calls,available,ctx){
  if(!Array.isArray(calls)||!calls.length||calls.length>5)return false;
  for(const call of calls){
   const tool=registry.get(call.tool);
   if(!tool||!available.some(t=>t.name===call.tool)||!validateToolArgs(tool.args,call.args))return false;
  }
  cancel();steps=calls.slice();offered=available;context=ctx;return true;
 }
 function tick(dt){
  if(!context)return;
  try{
   if(!context.valid()){cancel();return;}
   if(current){
    elapsed+=Math.max(0,dt);
    const result=current.poll(dt);
    if(result==='running'&&elapsed<60)return;
    if(result!=='done'){fail();return;}
    current=null;
   }
   if(!steps.length){const ended=context;cancel();onComplete(ended);return;}
   const call=steps.shift();
   const handle=executeTool(registry,call,offered,{...context,hasNext:steps.length>0});
   if(handle===true)return;
   if(typeof handle?.poll!=='function'){fail();return;}
   current=handle;elapsed=0;
  }catch(error){console.warn('AI companion plan failed',error);fail();}
 }
 return {start,tick,cancel,active:()=>Boolean(context)};
}
