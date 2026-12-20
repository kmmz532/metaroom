import { VRMLookAtBoneApplier, VRMExpression, VRMExpressionMorphTargetBind, VRMLookAtExpressionApplier, VRMLookAtRangeMap } from '@pixiv/three-vrm';
import { annotateSharedVrm } from '@metaroom/avatar/avatar-shared-rig.js';
import './face-effects.js';

const DIRECTIONS=['lookLeft','lookRight','lookUp','lookDown'];
const RANGES=['rangeMapHorizontalInner','rangeMapHorizontalOuter','rangeMapVerticalDown','rangeMapVerticalUp'];
const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
const validRange=(r,max=1)=>Array.isArray(r)&&r.length===2&&finite(r[0],.001,180)&&finite(r[1],0,max);
const validFront=v=>Array.isArray(v)&&v.length===3&&v.every(n=>finite(n,-1,1))&&Math.hypot(...v)>.99&&Math.hypot(...v)<1.01;
const override=x=>['none','block','blend'].includes(x)?x:'none';

// Capture node correspondence before the existing exporter removes normalized helpers.
export function annotateSharedGaze(source,target,avatar,annotate=annotateSharedVrm){
 const src=[],dst=[];
 source.traverse(n=>src.push(n));target.traverse(n=>dst.push(n));
 const map=new Map(src.map((n,i)=>[n,dst[i]]));
 annotate(source,target,avatar);
 if(source!==avatar.root)return;
 const vrm=avatar.vrm,applier=vrm?.lookAt?.applier;
 const bone=applier instanceof VRMLookAtBoneApplier;
 if(!bone&&!(applier instanceof VRMLookAtExpressionApplier))return;
 const model=map.get(vrm.scene);
 if(!model)return;
 const ranges=RANGES.map(k=>[applier[k]?.inputMaxValue,applier[k]?.outputScale]);
 if(!ranges.every(r=>validRange(r,bone?180:1)))return;
 if(bone){
  const front=applier.faceFront.toArray();
  if(validFront(front))model.userData.sharedGaze={version:1,type:'bone',ranges,front};
  return;
 }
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
export function createSharedGaze(root,manager,humanoid=null){
 let data=null,model=null;
 root.traverse(n=>{if(n.userData.sharedVrmModel===1&&n.userData.sharedGaze?.version===1){model=n;data=n.userData.sharedGaze;}});
 if(!data||!Array.isArray(data.ranges)||data.ranges.length!==4)return null;
 if(data.type==='bone'){
  if(!humanoid||!validFront(data.front)||!data.ranges.every(r=>validRange(r,180)))return null;
  if(!['leftEye','rightEye'].every(name=>humanoid.getRawBoneNode(name)?.parent&&humanoid.getNormalizedBoneNode(name)))return null;
  // Construct in the original model space, before VRM0 orientation, sizing
  // and actor yaw. Raw rest transforms are model metadata, not live gaze.
  const parent=model.parent,position=model.position.clone(),rotation=model.quaternion.clone(),scale=model.scale.clone();
  const saved=Object.values(humanoid.humanBones).map(({node})=>({node,position:node.position.clone(),quaternion:node.quaternion.clone(),scale:node.scale.clone()}));
  try{
   model.removeFromParent();model.position.set(0,0,0);model.quaternion.identity();model.scale.setScalar(1);
   humanoid.resetRawPose();model.updateMatrixWorld(true);
   const applier=new VRMLookAtBoneApplier(humanoid,...data.ranges.map(r=>new VRMLookAtRangeMap(...r)));
   applier.faceFront.fromArray(data.front);return applier;
  }finally{
   for(const v of saved){v.node.position.copy(v.position);v.node.quaternion.copy(v.quaternion);v.node.scale.copy(v.scale);}
   model.position.copy(position);model.quaternion.copy(rotation);model.scale.copy(scale);parent?.add(model);root.updateMatrixWorld(true);
  }
 }
 if(!manager||!data.ranges.every(r=>validRange(r))||!Array.isArray(data.definitions))return null;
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
