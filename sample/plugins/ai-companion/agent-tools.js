// Model output is a request, never executable code. Only registered tools
// with valid arguments and a currently satisfied availability check can run.
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
export function availableTools(registry){
 return registry.entries().filter(([,tool])=>tool.available?.()!==false)
  .map(([name,tool])=>({name,description:tool.description,args:tool.args??{}}));
}
export function toolPrompt(tools){
 return [
  'Choose at most ONE tool for a requested physical action. Interpret the meaning, not just exact words.',
  'Use only the available tools below. For ordinary chat or questions, return {"reply":"short natural reply"}.',
  'For an action, output ONLY {"tool":"name","args":{}} with the required arguments; no narration or Markdown.',
  'Never claim an action has been completed in a chat reply. Do not invent a tool.',
  'Available tools: '+JSON.stringify(tools),
  'Example: うろうろして / walk around randomly -> {"tool":"wander","args":{"seconds":10}} (only if available).'
 ].join('\n');
}
export function parseAgentOutput(raw){
 if(typeof raw!=='string'||raw.length>2000)return null;
 const text=raw.replace(/<think>[\s\S]*?<\/think>/g,'').trim().replace(/^```(?:json)?\s*|\s*```$/gi,'').trim();
 let value;
 try{value=JSON.parse(text);}catch{return null;}
 if(!object(value))return null;
 if(typeof value.tool==='string'&&Object.keys(value).every(k=>k==='tool'||k==='args')&&object(value.args??{}))
  return {tool:value.tool,args:value.args??{}};
 if(typeof value.reply==='string'&&Object.keys(value).length===1&&value.reply.trim())return {reply:value.reply};
 return null;
}
export function validateToolArgs(schema={},args){
 if(!object(args)||Object.keys(args).some(key=>!Object.hasOwn(schema,key)))return null;
 const result=Object.create(null);
 for(const [key,spec] of Object.entries(schema)){
  const value=Object.hasOwn(args,key)?args[key]:spec.default;
  if(value===undefined){if(spec.optional)continue;return null;}
  if(spec.type==='integer'){
   if(!Number.isInteger(value)||value<spec.min||value>spec.max)return null;
  }else if(spec.type==='enum'){
   if(!spec.values.includes(value))return null;
  }else return null;
  result[key]=value;
 }
 return result;
}
export function executeTool(registry,call,offered,context={}){
 if(!call?.tool||!offered.some(tool=>tool.name===call.tool)||!registry.has(call.tool))return null;
 const tool=registry.get(call.tool);
 if(tool.available?.()===false)return null;
 const args=validateToolArgs(tool.args,call.args);
 if(!args)return null;
 return tool.execute(args,context)??null;
}
