import * as THREE from 'three';
import { flashlightModel } from './flashlight.js';

const material=(color,metalness=0,roughness=.55)=>new THREE.MeshStandardMaterial({color,metalness,roughness});
function box(group,mat,x,y,z,w,h,d){
 const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
 mesh.position.set(x,y,z);group.add(mesh);return mesh;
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
export function resetHeldModels(...models){for(const model of models)model.visible=false;}
export function keyModel(){
 const group=new THREE.Group(),brass=material(0xb69a60,.65,.36);
 const ring=new THREE.Mesh(new THREE.TorusGeometry(.045,.009,8,20),brass);
 ring.rotation.x=Math.PI/2;ring.position.x=-.062;group.add(ring);
 box(group,brass,.045,0,0,.14,.014,.022);
 box(group,brass,.105,0,.023,.025,.014,.045);
 box(group,brass,.073,0,.014,.018,.014,.028);
 return group;
}
export function lockpickModel(){
 const g=new THREE.Group(), steel=material(0xa6a8a5,.75,.32), handle=material(0x4c3425,.1);
 box(g,steel,0,0,0,.022,.018,.27);
 box(g,steel,.035,0,.125,.09,.018,.023);
 box(g,handle,0,0,-.105,.055,.037,.13);
 return g;
}
export function lighterModel(){
 const g=new THREE.Group(), brass=material(0xab8a50,.65,.33), steel=material(0x858b8e,.7,.32), dark=material(0x262523);
 box(g,brass,0,0,0,.072,.10,.042);
 box(g,steel,0,.064,0,.072,.028,.042);
 box(g,dark,0,.079,0,.027,.01,.026);
 for(let k=0;k<4;k++)box(g,dark,-.022+k*.014,.065,.022,.006,.009,.003);
 const flame=new THREE.Mesh(new THREE.ConeGeometry(.014,.045,12),new THREE.MeshBasicMaterial({color:0xffbe63}));
 flame.position.y=.107;flame.visible=false;g.add(flame);g.userData.flame=flame;
 return g;
}
export function disposeItem(model){
 const mats=new Set();model.traverse(n=>{n.geometry?.dispose();if(n.material)mats.add(n.material);});for(const m of mats)m.dispose();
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
