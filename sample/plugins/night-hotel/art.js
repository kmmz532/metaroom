import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const artTextures={
 floor:new URL('./art/textures/floor_wood_planks_wide.png',import.meta.url).href,
 wood:new URL('./art/textures/floor_wood_planks.png',import.meta.url).href,
 wall:new URL('./art/textures/pattern_23.png',import.meta.url).href,
 carpet:new URL('./art/textures/pattern_12.png',import.meta.url).href
};
const urls={
 books:new URL('./art/models/books.glb',import.meta.url).href,
 lamp:new URL('./art/models/lampRoundTable.glb',import.meta.url).href,
 radio:new URL('./art/models/radio.glb',import.meta.url).href,
 pillow:new URL('./art/models/pillow.glb',import.meta.url).href,
 bench:new URL('./art/models/benchCushionLow.glb',import.meta.url).href
};
const models=new Map();
let loader;
const colors={wood:0x624536,carpet:0x722e36,carpetDarker:0x59323a,carpetWhite:0xc9bda5,plant:0x56634c,metal:0xb19a68,metalMedium:0x45433e,lamp:0xe1ca91};
function load(name){
 if(!models.has(name)){
  loader??=new GLTFLoader();
  models.set(name,loader.loadAsync(urls[name]).then(gltf=>gltf.scene).catch(error=>{models.delete(name);throw error;}));
 }
 return models.get(name);
}
export function prefetchHotelArt(){for(const name of Object.keys(urls))load(name).catch(()=>{});}
export function mountArt(parent,name,{x,y,z,w,h,d,yaw=0},fallback){
 const anchor=new THREE.Group();anchor.position.set(x,y,z);parent.add(anchor);
 load(name).then(template=>{
  for(let node=anchor;node;node=node.parent)if(node.userData.hotelDisposed)return;
  if(!anchor.parent)return;
  const model=template.clone(true);
  model.traverse(node=>{
   if(!node.isMesh)return;
   node.geometry=node.geometry.clone();
   const clone=material=>{const m=material.clone();if(colors[m.name]!==undefined)m.color.setHex(colors[m.name]);return m;};
   node.material=Array.isArray(node.material)?node.material.map(clone):clone(node.material);
  });
  const rotated=new THREE.Group();rotated.add(model);model.rotation.y=yaw;
  rotated.updateMatrixWorld(true);
  const bounds=new THREE.Box3().setFromObject(rotated),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
  const fit=new THREE.Vector3(w/Math.max(size.x,1e-4),h/Math.max(size.y,1e-4),d/Math.max(size.z,1e-4));
  rotated.scale.copy(fit);rotated.position.set(-center.x*fit.x,-bounds.min.y*fit.y,-center.z*fit.z);
  anchor.add(rotated);
  if(fallback)fallback.visible=false;
 }).catch(()=>{});
 return anchor;
}
