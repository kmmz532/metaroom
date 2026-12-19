import * as THREE from 'three';
import { renderToImageUrl } from 'metaroom/offscreen-image.js';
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
// An open pocket watch: the dial faces +Z, the crown and bow are above it.
export const watchModel=()=>shared('watch',buildWatch);
function buildWatch(){
 const g=new THREE.Group(),brass=material(0xb3914f,.75,.32),dial=material(0xe4d9bd,0,.6),dark=material(0x241f19,.1,.6);
 part(g,brass,new THREE.CylinderGeometry(.036,.036,.011,40),0,0,0,Math.PI/2);
 part(g,brass,new THREE.TorusGeometry(.035,.0042,10,44),0,0,.004);
 part(g,dial,new THREE.CylinderGeometry(.0315,.0315,.002,40),0,0,.0062,Math.PI/2);
 for(let i=0;i<12;i++){const a=i*Math.PI/6;part(g,dark,new THREE.BoxGeometry(.0014,i%3?.004:.007,.001),Math.sin(a)*.026,Math.cos(a)*.026,.0076,0,0,-a);}
 part(g,dark,new THREE.BoxGeometry(.0022,.016,.001),-.0055,.0055,.0082,0,0,Math.PI/4);
 part(g,dark,new THREE.BoxGeometry(.0016,.024,.001),.0055,.0105,.0086,0,0,-.48);
 part(g,brass,new THREE.SphereGeometry(.0026,10,8),0,0,.0084);
 part(g,brass,new THREE.CylinderGeometry(.0045,.0055,.010,14),0,.042,0);
 part(g,brass,new THREE.TorusGeometry(.0095,.0019,8,24),0,.054,0);
 for(let i=0;i<7;i++)part(g,brass,new THREE.TorusGeometry(.0048,.0012,6,14),.004+i*.0068,.064+Math.sin(i*.8)*.004,0,i%2?Math.PI/2:0);
 return compact(g);
}
// A corked glass phial of salt with a paper label.
export const saltModel=()=>shared('salt',buildSalt);
function buildSalt(){
 const g=new THREE.Group(),salt=material(0xf1eee4,0,.95),cork=material(0x9a7448,0,.9),paper=material(0xcdb98d,0,.85),twine=material(0x7c2f26,0,.9);
 const glass=new THREE.MeshStandardMaterial({color:0xbfd3cf,roughness:.12,transparent:true,opacity:.34,depthWrite:false});
 const profile=[[0,-.045],[.024,-.045],[.0265,-.042],[.0265,.018],[.022,.028],[.0125,.035],[.0125,.047],[.0145,.049]].map(([x,y])=>new THREE.Vector2(x,y));
 part(g,salt,new THREE.LatheGeometry([[0,-.042],[.0235,-.042],[.0235,.008],[.012,.014],[0,.016]].map(([x,y])=>new THREE.Vector2(x,y)),24));
 part(g,cork,new THREE.CylinderGeometry(.0125,.0105,.020,16),0,.052);
 part(g,paper,new THREE.CylinderGeometry(.0269,.0269,.026,24,1,true,-.9,1.8),0,-.014);
 part(g,twine,new THREE.TorusGeometry(.0135,.0017,6,20),0,.039,0,Math.PI/2);
 part(g,glass,new THREE.LatheGeometry(profile,24));
 return compact(g);
}
// Shop goods that are used on the spot.
export const bandageModel=()=>shared('bandage',()=>{
 const g=new THREE.Group(),gauze=material(0xe6dfcc,0,.95),edge=material(0xcfc5ac,0,.95),red=material(0x9c3327,0,.8);
 part(g,gauze,new THREE.CylinderGeometry(.034,.034,.052,28),0,0,0);
 for(const y of [-.0265,.0265])for(const r of [.012,.020,.028])part(g,edge,new THREE.TorusGeometry(r,.0016,6,26),0,y,0,Math.PI/2);
 part(g,edge,new RoundedBoxGeometry(.034,.050,.003,2,.001),.018,0,.0335,0,.45);
 for(const [w,h] of [[.020,.0065],[.0065,.020]])part(g,red,new THREE.BoxGeometry(w,h,.002),-.006,0,.0345);
 return compact(g);
});
export const batteryModel=()=>shared('battery',()=>{
 const g=new THREE.Group(),body=material(0x2c3b36,.25,.45),band=material(0xb08a45,.7,.35),steel=material(0xb9bbb6,.8,.3);
 for(const x of [-.019,.019]){
  part(g,body,new THREE.CylinderGeometry(.0165,.0165,.056,22),x,-.006);
  part(g,band,new THREE.CylinderGeometry(.0168,.0168,.018,22),x,.031);
  part(g,steel,new THREE.CylinderGeometry(.006,.006,.006,14),x,.043);
  part(g,steel,new THREE.CylinderGeometry(.0155,.0155,.002,22),x,-.035);
 }
 return compact(g);
});
const MODELS={lockpick:lockpickModel,lighter:lighterModel,watch:watchModel,salt:saltModel,glowstick:glowStickModel,battery:batteryModel,bandage:bandageModel};
// The item as it lies on furniture or stands on the shop's tray.
export function displayModel(kind){
 const model=MODELS[kind]();
 if(kind==='lighter'||kind==='watch')model.rotation.x=kind==='watch'?-Math.PI/2:Math.PI/2;
 return restModel(model);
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
// items: [[id, make]], where make returns a new model.
export async function createItemThumbnails(renderer,items=[['F',()=>flashlightModel().model],['P',lockpickModel],['L',lighterModel],['W',watchModel],['S',saltModel]]){
 const urls={};
 const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(32,1,.01,20);
 scene.add(new THREE.HemisphereLight(0xfff0d4,0x66574a,2.4));
 const key=new THREE.DirectionalLight(0xffe6c7,3);key.position.set(3,5,4);scene.add(key);
 const fill=new THREE.DirectionalLight(0xb6d4ff,1.3);fill.position.set(-4,2,-3);scene.add(fill);
 for(const [id,make] of items){
  const model=make();model.visible=true;
  const box=new THREE.Box3().setFromObject(model), center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3());
  const pivot=new THREE.Group();model.position.sub(center);pivot.add(model);
  pivot.rotation.set(-.20,-.60,-.27);scene.add(pivot);
  const radius=Math.max(size.x,size.y,size.z)*.5;
  camera.position.set(1,.85,1.2).normalize().multiplyScalar(radius/Math.tan(Math.PI*32/360)*1.24);camera.lookAt(0,0,0);
  try{urls[id]=await renderToImageUrl(renderer,scene,camera,{width:112});}
  catch(error){console.warn('Item thumbnail failed',id,error);/* The item name stays readable. */}
  disposeItem(model);pivot.removeFromParent();
 }
 return urls;
}
