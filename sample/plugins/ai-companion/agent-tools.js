// Model output is a request, never executable code. Only registered tools
// with valid arguments and a currently satisfied availability check can run.
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
export function availableTools(registry){
 return registry.entries().filter(([,tool])=>tool.available?.()!==false)
  .map(([name,tool])=>({name,description:tool.description,args:tool.args??{}}));
}
// LFM2.5's native tool format, as documented in its model card.
export function toolPrompt(tools){
 const definitions=tools.map(({name,description,args})=>({
  name,description,parameters:{type:'object',
   properties:Object.fromEntries(Object.entries(args).map(([key,spec])=>[key,spec.type==='enum'?{type:'string',enum:spec.values}:{type:'integer',minimum:spec.min,maximum:spec.max,...(spec.default!==undefined?{default:spec.default}:{})}])),
   required:Object.entries(args).filter(([,spec])=>!spec.optional&&spec.default===undefined).map(([key])=>key),
   additionalProperties:false}
 }));
 return 'Use at most one tool when the player asks you to perform an action. Answer ordinary conversation naturally in plain text. Do not claim an action has happened before it runs.\nList of tools: '+JSON.stringify(definitions);
}
// Only a single function with keyword arguments and scalar literal values is
// accepted. No eval, expressions, nested calls, or arbitrary code execution.
function parseNative(text){
 const match=/^\s*\[\s*([A-Za-z][A-Za-z0-9_-]*)\s*\(([\s\S]*?)\)\s*\]\s*$/.exec(text);
 if(!match)return null;
 const args=Object.create(null);
 let rest=match[2].trim();
 while(rest){
  const arg=/^([A-Za-z][A-Za-z0-9_]*)\s*=\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|-?\d+)(?:\s*,\s*|\s*$)/.exec(rest);
  if(!arg||Object.hasOwn(args,arg[1]))return null;
  let value;
  try{value=arg[2][0]==="'"?arg[2].slice(1,-1):JSON.parse(arg[2]);}catch{return null;}
  args[arg[1]]=value;
  rest=rest.slice(arg[0].length);
 }
 return {tool:match[1],args};
}
export function parseAgentOutput(raw){
 if(typeof raw!=='string'||raw.length>2000)return null;
 const text=raw.replace(/<think>[\s\S]*?<\/think>/g,'').replace(/<\|im_end\|>|<\|endoftext\|>/g,'').trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi,'').trim();
 if(!text||text.includes('<think>'))return null;
 const tagged=/<\|tool_call_start\|>([\s\S]*?)<\|tool_call_end\|>/.exec(text);
 if(tagged){
  if(text.match(/<\|tool_call_start\|>/g).length!==1)return null;
  return parseNative(tagged[1]);
 }
 if(text.includes('<|tool_call_'))return null;
 const native=parseNative(text);
 if(native)return native;
 // Some tokenizers remove the tool markers but leave the call and narration.
 const leading=/^\s*(\[\s*[A-Za-z][A-Za-z0-9_-]*\s*\([^\n]*?\)\s*\])(?:\s+|(?=[^\x00-\x7f]))/.exec(text);
 if(leading)return parseNative(leading[1]);
 let value;
 try{value=JSON.parse(text);}catch{
  // Never display malformed tool markup as conversational text.
  if(/^[{\[]|[{}\[\]]|<\|/.test(text))return null;
  return {reply:text};
 }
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
