import { VRMExpression, VRMExpressionMorphTargetBind, VRMLookAtExpressionApplier, VRMLookAtRangeMap } from '@pixiv/three-vrm';
import { annotateSharedVrm } from '@metaroom/avatar/avatar-shared-rig.js';

const DIRECTIONS=['lookLeft','lookRight','lookUp','lookDown'];
const RANGES=['rangeMapHorizontalInner','rangeMapHorizontalOuter','rangeMapVerticalDown','rangeMapVerticalUp'];
const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
const validRange=r=>Array.isArray(r)&&r.length===2&&finite(r[0],.001,180)&&finite(r[1],0,1);
const override=x=>['none','block','blend'].includes(x)?x:'none';

// Capture node correspondence before the existing exporter removes normalized helpers.
export function annotateSharedGaze(source,target,avatar,annotate=annotateSharedVrm){
 const src=[],dst=[];
 source.traverse(n=>src.push(n));target.traverse(n=>dst.push(n));
 const map=new Map(src.map((n,i)=>[n,dst[i]]));
 annotate(source,target,avatar);
 if(source!==avatar.root)return;
 const vrm=avatar.vrm,applier=vrm?.lookAt?.applier;
 if(!(applier instanceof VRMLookAtExpressionApplier))return;
 const model=map.get(vrm.scene);
 if(!model)return;
 const ranges=RANGES.map(k=>[applier[k]?.inputMaxValue,applier[k]?.outputScale]);
 if(!ranges.every(validRange))return;
 const definitions=[];
 for(const name of DIRECTIONS){
  const expression=vrm.expressionManager?.getExpression(name);
  if(!expression)continue;
  definitions.push({name,binary:expression.isBinary===true,blink:expression.overrideBlink,mouth:expression.overrideMouth,look:expression.overrideLookAt});
  for(const bind of expression.binds??expression._binds??[]){
   if(!Number.isInteger(bind.index))continue;
   for(const primitive of bind.primitives??[]){
    const node=map.get(primitive);
    if(!node?.morphTargetInfluences||bind.index<0||bind.index>=node.morphTargetInfluences.length)continue;
    node.morphTargetInfluences[bind.index]=0;
    if(Array.isArray(node.userData.sharedMorphWeights))node.userData.sharedMorphWeights[bind.index]=0;
    (node.userData.sharedGazeBinds??=[]).push({name,index:bind.index,weight:bind.weight??1});
   }
  }
 }
 if(definitions.length)model.userData.sharedGaze={version:1,ranges,definitions};
}

// Reuse the same VRM expression manager as the rest of the face so overrideLookAt
// rules and binary expressions are honored. Untrusted shared metadata is bounded.
export function createSharedGaze(root,manager){
 if(!manager)return null;
 let data=null;
 root.traverse(n=>{if(n.userData.sharedVrmModel===1&&n.userData.sharedGaze?.version===1)data=n.userData.sharedGaze;});
 if(!data||!Array.isArray(data.ranges)||data.ranges.length!==4||!data.ranges.every(validRange)||!Array.isArray(data.definitions))return null;
 const expressions=new Map();
 for(const def of data.definitions.slice(0,4)){
  if(!def||!DIRECTIONS.includes(def.name)||expressions.has(def.name)||manager.getExpression(def.name))continue;
  const e=new VRMExpression(def.name);e.isBinary=def.binary===true;
  e.overrideBlink=override(def.blink);e.overrideMouth=override(def.mouth);e.overrideLookAt=override(def.look);
  expressions.set(def.name,e);
 }
 let count=0;
 root.traverse(mesh=>{
  if(!mesh.isMesh||!mesh.morphTargetInfluences||!Array.isArray(mesh.userData.sharedGazeBinds))return;
  for(const bind of mesh.userData.sharedGazeBinds.slice(0,64)){
   if(count>=4096||!bind||!Number.isInteger(bind.index)||bind.index<0||bind.index>=mesh.morphTargetInfluences.length||!finite(bind.weight,0,1))continue;
   const e=expressions.get(bind.name);if(!e)continue;
   e.addBind(new VRMExpressionMorphTargetBind({primitives:[mesh],index:bind.index,weight:bind.weight}));count++;
  }
 });
 if(!count)return null;
 for(const e of expressions.values())manager.registerExpression(e);
 return new VRMLookAtExpressionApplier(manager,...data.ranges.map(r=>new VRMLookAtRangeMap(...r)));
}
export function gazeSampleTime(time,age=0){
 return finite(time,0,86400)?time+Math.max(0,Math.min(2,Number.isFinite(age)?age:0)):null;
}
