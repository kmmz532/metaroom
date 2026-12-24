import { scaredBrows } from 'metaroom/avatar/scared-brows.js';
import { scaredMouth } from 'metaroom/avatar/scared-mouth.js';

export function fearWeights(parts,strength,time=0,{reduced=false,waiting=false,initial=false}={}){
 const has=id=>parts.has(id),weights={};
 const shock=Math.exp(-Math.max(0,time)*2.5)*(waiting?.45:1);
 if(has('eyeWide'))weights.eyeWide=initial?.65+.35*strength:Math.min(1,.42+.43*strength+.20*shock);
 Object.assign(weights,scaredBrows({lift:initial?.85+.15*strength:.8+.2*strength,has}));
 Object.assign(weights,scaredMouth({open:initial?.42+.48*strength:.25+.25*strength+.45*shock,time,tremble:initial||reduced?0:strength,has}));
 return weights;
}

// Prefer the model-authored expression. Fall back to individual morphs.
export function fearFace(parts,strength,time,options={}){
 if(!(strength>0))return {};
 if(parts.has('surprised')&&!parts.has('mouthOpen')&&!parts.has('mouthO'))return {expression:'surprised',face:{}};
 const face=fearWeights(parts,Math.min(1,strength),time,options);
 return Object.keys(face).length?{expression:undefined,face}:{};
}

// The fear of one member over time: a brief startle whenever the strength changes, then sustained fear.
// Shared by the local player and the companion. update returns fearFace's { expression, face }.
export function createFearFace(){
 let strength=0,time=0;
 return {update(parts,next,dt,options={}){
  if(next===strength)time+=dt;else{strength=next;time=0;}
  return fearFace(parts,strength,time,{waiting:strength<.5,...options});
 }};
}
