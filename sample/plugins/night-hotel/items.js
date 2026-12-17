import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { flashlightModel } from './flashlight.js';
import { batchRoom } from './render.js';

const material=(color,metalness=0,roughness=.55)=>new THREE.MeshStandardMaterial({color,metalness,roughness});
function part(group,mat,geometry,x=0,y=0,z=0,rx=0,ry=0,rz=0){
 const mesh=new THREE.Mesh(geometry,mat);
 mesh.position.set(x,y,z);mesh.rotation.set(rx,ry,rz);group.add(mesh);return mesh;
}
// Bevelled plate cut from an outline in the XY plane and centred on z=0.
function plate(points,depth,bevel=.0015){
 const shape=new THREE.Shape(points.map(([x,y])=>new THREE.Vector2(x,y)));
 return new THREE.ExtrudeGeometry(shape,{depth:depth-2*bevel,bevelThickness:bevel,bevelSize:bevel,bevelOffset:-bevel,bevelSegments:2}).translate(0,0,-depth/2+bevel);
}
// One mesh per material. Extruded and indexed primitives must share a layout to be merged.
function compact(group){
 for(const mesh of group.children)if(mesh.geometry.index){const flat=mesh.geometry.toNonIndexed();mesh.geometry.dispose();mesh.geometry=flat;}
 batchRoom(group);return group;
}
// Local tool axes and grip points match the actual geometry below.
function toolGeometry(code){
 return code==='K'?{axis:new THREE.Vector3(1,0,0),grip:new THREE.Vector3(-.062,0,0),length:.1795}:
 {axis:new THREE.Vector3(0,0,1),grip:new THREE.Vector3(0,0,-.105),length:.2415};
}
export function lockFrame(lock){
 const face=lock.userData.lockFace??1;
 const mouth=lock.localToWorld(new THREE.Vector3(0,0,face*.017));
 const normal=lock.localToWorld(new THREE.Vector3(0,0,face*.117)).sub(mouth).normalize();
 return {mouth,normal};
}
export function unlockGrip(lock,code,insert=0){
 const {mouth,normal}=lockFrame(lock);
 return mouth.addScaledVector(normal,toolGeometry(code).length-insert);
}
export function placeHandTool(model,code,hand,forward,twist=0){
 const {axis,grip}=toolGeometry(code);
 const direction=forward.clone().normalize();
 model.quaternion.setFromUnitVectors(axis,direction);
 if(twist)model.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(direction,twist));
 model.position.copy(hand).sub(grip.applyQuaternion(model.quaternion));
 model.visible=true;
}
// Place a detached visual on a horizontal support, centred on its footprint.
// Keep this independent of the held-tool coordinate system.
export function restModel(model){
 model.updateMatrixWorld(true);
 const bounds=new THREE.Box3().setFromObject(model);
 if(!bounds.isEmpty())model.position.add(new THREE.Vector3(-(bounds.min.x+bounds.max.x)/2,-bounds.min.y+.002,-(bounds.min.z+bounds.max.z)/2));
 return model;
}
export function resetHeldModels(...models){for(const model of models)model.visible=false;}
// Copies share the merged geometry, as every room holds at least one key.
const templates=new Map(),templateResources=new WeakSet();
export const isSharedItemResource=resource=>templateResources.has(resource);
function shared(name,build){
 if(!templates.has(name)){
  const template=build();
  template.traverse(node=>{
   if(node.geometry)templateResources.add(node.geometry);
   for(const mat of Array.isArray(node.material)?node.material:[node.material])if(mat)templateResources.add(mat);
  });
  templates.set(name,template);
 }
 return templates.get(name).clone(true);
}
export const keyModel=()=>shared('key',buildKey);
export const lockpickModel=()=>shared('lockpick',buildLockpick);
function buildKey(){
 const group=new THREE.Group(),brass=material(0xb69a60,.72,.34),worn=material(0x7d6436,.6,.5);
 // Trefoil bow, turned collars and a notched bit; the tip stays at x=.1175.
 for(const [x,z] of [[-.083,0],[-.053,.024],[-.053,-.024]])part(group,brass,new THREE.TorusGeometry(.021,.0058,10,24),x,0,z,Math.PI/2);
 part(group,worn,new THREE.SphereGeometry(.0095,14,10),-.060);
 part(group,brass,new THREE.CylinderGeometry(.0068,.0078,.148,16),.0435,0,0,0,0,-Math.PI/2);
 for(const [x,r] of [[-.027,.0125],[-.018,.0105],[.073,.0095]])part(group,worn,new THREE.TorusGeometry(r-.003,.0034,8,18),x,0,0,0,Math.PI/2);
 part(group,brass,plate([[.080,.004],[.1125,.004],[.1125,.047],[.104,.047],[.104,.033],[.098,.033],[.098,.047],[.088,.047],[.088,.027],[.080,.027]],.009),0,0,0,Math.PI/2);
 return compact(group);
}
function buildLockpick(){
 const g=new THREE.Group(),steel=material(0xa6a8a5,.8,.3),handle=material(0x4c3425,.05,.62),brass=material(0xa98c52,.7,.38);
 // Slim hooked pick ending at z=.1365, with a scaled wooden grip and a tension wrench.
 part(g,steel,plate([[-.0055,-.06],[.0055,-.06],[.0038,.104],[.006,.117],[.017,.127],[.015,.1365],[.005,.133],[-.004,.121],[-.0055,.104]],.0055,.001),0,0,0,Math.PI/2);
 for(const side of [-1,1])part(g,handle,new RoundedBoxGeometry(.034,.011,.128,3,.005),0,side*.0075,-.105);
 for(const z of [-.145,-.105,-.065])part(g,brass,new THREE.CylinderGeometry(.0045,.0045,.028,12),0,0,z);
 part(g,brass,new RoundedBoxGeometry(.03,.02,.01,2,.003),0,0,-.04);
 part(g,steel,plate([[.021,-.135],[.026,-.135],[.026,.075],[.047,.075],[.047,.081],[.021,.081]],.004,.0008),0,0,0,Math.PI/2);
 return compact(g);
}
export function lighterModel(){
 const g=new THREE.Group(),brass=material(0xab8a50,.72,.3),steel=material(0x9aa0a2,.75,.3),dark=material(0x262523,.2,.8);
 part(g,brass,new RoundedBoxGeometry(.072,.10,.032,4,.007));
 part(g,steel,new RoundedBoxGeometry(.064,.012,.026,3,.003),0,.054);
 // Perforated chimney, wick, flint wheel and the lid swung open on its hinge.
 part(g,steel,new RoundedBoxGeometry(.034,.032,.022,3,.004),-.006,.074);
 for(const side of [-1,1])for(let k=0;k<6;k++)part(g,dark,new THREE.CylinderGeometry(.0028,.0028,.0012,10),-.015+(k%3)*.009,.069+Math.floor(k/3)*.010,side*.0112,Math.PI/2);
 part(g,dark,new THREE.CylinderGeometry(.003,.003,.012,8),-.006,.092);
 part(g,dark,new THREE.CylinderGeometry(.0085,.0085,.011,18),.021,.077,0,Math.PI/2);
 for(const side of [-1,1])part(g,steel,new THREE.CylinderGeometry(.005,.005,.004,12),.021,.077,side*.0075,Math.PI/2);
 part(g,steel,new THREE.CylinderGeometry(.0032,.0032,.026,10),-.037,.052,0,Math.PI/2);
 part(g,brass,new RoundedBoxGeometry(.072,.044,.032,4,.007),-.062,.084,0,0,0,1.95);
 compact(g);
 const flame=new THREE.Mesh(new THREE.LatheGeometry([[0,0],[.007,.004],[.0105,.013],[.008,.026],[.003,.04],[0,.05]].map(([x,y])=>new THREE.Vector2(x,y)),16),new THREE.MeshBasicMaterial({color:0xffbe63}));
 flame.position.set(-.006,.094,0);flame.visible=false;g.add(flame);g.userData.flame=flame;
 return g;
}
export function glowStickModel(){
 const g=new THREE.Group(),dark=material(0x1f2622,.1,.6);
 const glow=new THREE.MeshStandardMaterial({color:0x81e2aa,emissive:0x3daa64,emissiveIntensity:.5,roughness:.3});
 part(g,glow,new THREE.CapsuleGeometry(.016,.19,6,16),0,0,0,Math.PI/2);
 part(g,dark,new THREE.CylinderGeometry(.0185,.0185,.026,16),0,0,-.098,Math.PI/2);
 part(g,dark,new THREE.TorusGeometry(.010,.003,8,16),0,0,-.122,0,Math.PI/2);
 return compact(g);
}
export function disposeItem(model){
 const resources=new Set();
 model.traverse(n=>{
  if(n.geometry&&!isSharedItemResource(n.geometry))resources.add(n.geometry);
  for(const mat of Array.isArray(n.material)?n.material:[n.material])if(mat&&!isSharedItemResource(mat))resources.add(mat);
 });
 for(const resource of resources)resource.dispose();
 model.removeFromParent();
}
export function createItemThumbnails(){
 const urls={};
 let renderer;
 try{
  renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
  renderer.setSize(112,112,false);renderer.setClearColor(0,0);
  const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(32,1,.01,20);
  scene.add(new THREE.HemisphereLight(0xfff0d4,0x66574a,2.4));
  const key=new THREE.DirectionalLight(0xffe6c7,3);key.position.set(3,5,4);scene.add(key);
  const fill=new THREE.DirectionalLight(0xb6d4ff,1.3);fill.position.set(-4,2,-3);scene.add(fill);
  for(const [id,make] of [['F',()=>flashlightModel().model],['P',lockpickModel],['L',lighterModel]]){
   const model=make();model.visible=true;
   const box=new THREE.Box3().setFromObject(model), center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3());
   const pivot=new THREE.Group();model.position.sub(center);pivot.add(model);
   pivot.rotation.set(-.20,-.60,-.27);scene.add(pivot);
   const radius=Math.max(size.x,size.y,size.z)*.5;
   camera.position.set(1,.85,1.2).normalize().multiplyScalar(radius/Math.tan(Math.PI*32/360)*1.24);camera.lookAt(0,0,0);
   renderer.render(scene,camera);urls[id]=renderer.domElement.toDataURL('image/png');
   disposeItem(model);pivot.removeFromParent();
  }
 }catch{/* A device unable to allocate an extra WebGL context keeps readable item names. */}
 finally{renderer?.dispose();renderer?.forceContextLoss();}
 return urls;
}
